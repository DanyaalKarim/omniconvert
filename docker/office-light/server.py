"""
OmniConvert light Office engine: LibreOffice and headless Chromium behind a tiny HTTP server, for
hosts with 512 MB of memory where Gotenberg does not fit. It answers the three Gotenberg 8 routes
the worker uses, so the worker's code is the same for both:

  POST /forms/libreoffice/convert      Word, Excel, PowerPoint -> PDF
  POST /forms/pdfengines/convert       PDF -> PDF/A (field "pdfa")
  POST /forms/chromium/convert/html    HTML -> PDF
  GET  /health

One conversion runs at a time (memory). Documents are untrusted: converters run as another user
with an empty environment, so they cannot read this process's key, and web pages are printed with
scripts off and no network. Callers must send "Authorization: Bearer $OFFICE_ENGINE_KEY".
Standard library only.
"""

import email.parser
import email.policy
import hmac
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "3000"))
KEY = os.environ.get("OFFICE_ENGINE_KEY", "")
TIMEOUT = int(os.environ.get("CONVERT_TIMEOUT_SECONDS", "170"))
MAX_BYTES = int(os.environ.get("MAX_FILE_MB", "25")) * 1024 * 1024
RUN_AS = os.environ.get("CONVERT_USER", "converter")
PROFILE = "/opt/lo-profile"

OFFICE = {"docx", "doc", "odt", "rtf", "xlsx", "xls", "ods", "pptx", "ppt", "odp"}
PDFA = {"PDF/A-1b": 1, "PDF/A-2b": 2, "PDF/A-3b": 3}

one_at_a_time = threading.Lock()
pages = {}  # token -> HTML being printed


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def run(command, folder):
    """Runs a converter as the other user; stops it and its children at the time limit."""
    process = subprocess.Popen(
        command,
        cwd=folder,
        env={"HOME": folder, "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "TMPDIR": folder},
        user=RUN_AS,
        group=RUN_AS,
        extra_groups=[],
        start_new_session=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        return process.wait(TIMEOUT)
    except subprocess.TimeoutExpired:
        raise Refused(503, "The conversion took too long.") from None
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait()


def filter_options(values):
    typed = {}
    for name, value in values.items():
        kind = "boolean" if isinstance(value, bool) else "long"
        typed[name] = {"type": kind, "value": str(value).lower()}
    return json.dumps(typed)


def soffice(folder, source, pdf_filter, options, extra=()):
    profile = os.path.join(folder, "profile")
    shutil.copytree(PROFILE, profile)
    hand_over(folder)
    run(
        [
            "soffice",
            f"-env:UserInstallation=file://{profile}",
            "--headless",
            "--invisible",
            "--nologo",
            "--nodefault",
            "--norestore",
            "--nolockcheck",
            *extra,
            "--convert-to",
            f"pdf:{pdf_filter}:{filter_options(options)}",
            "--outdir",
            os.path.join(folder, "out"),
            source,
        ],
        folder,
    )
    return os.path.join(folder, "out", "document.pdf")


def hand_over(folder):
    for root, _folders, files in os.walk(folder):
        shutil.chown(root, RUN_AS, RUN_AS)
        for name in files:
            shutil.chown(os.path.join(root, name), RUN_AS, RUN_AS)


def convert_office(folder, name, data, fields):
    extension = name.rsplit(".", 1)[-1].lower()
    if extension not in OFFICE:
        raise Refused(400, "Unsupported document type.")
    source = os.path.join(folder, f"document.{extension}")
    with open(source, "wb") as file:
        file.write(data)
    if extension in {"xlsx", "xls", "ods"}:
        pdf_filter = "calc_pdf_Export"
    elif extension in {"pptx", "ppt", "odp"}:
        pdf_filter = "impress_pdf_Export"
    else:
        pdf_filter = "writer_pdf_Export"
    options = {
        "UseLosslessCompression": True,
        "ReduceImageResolution": False,
        "ExportBookmarks": True,
        "ExportFormFields": True,
    }
    if fields.get("singlePageSheets") == "true":
        options["SinglePageSheets"] = True
    return soffice(folder, source, pdf_filter, options)


def convert_pdfa(folder, _name, data, fields):
    if fields.get("pdfa") not in PDFA:
        raise Refused(400, "Unknown PDF/A level.")
    source = os.path.join(folder, "document.pdf")
    with open(source, "wb") as file:
        file.write(data)
    return soffice(
        folder,
        source,
        "draw_pdf_Export",
        {"SelectPdfVersion": PDFA[fields["pdfa"]]},
        ("--infilter=draw_pdf_import",),
    )


def inches(fields, name, default):
    try:
        return min(40.0, max(0.0, float(fields.get(name, default))))
    except ValueError:
        return default


def convert_html(folder, _name, data, fields):
    width = inches(fields, "paperWidth", 8.27)
    height = inches(fields, "paperHeight", 11.7)
    if fields.get("landscape") == "true":
        width, height = height, width
    margins = " ".join(
        f"{inches(fields, f'margin{side}', 0.4)}in" for side in ("Top", "Right", "Bottom", "Left")
    )
    style = f"<style>@page{{size:{width}in {height}in;margin:{margins}}}</style>".encode()
    # After <head> if there is one; the doctype must stay first or the page prints in quirks mode.
    head = re.search(rb"<head[^>]*>", data[:100_000], re.I) or re.search(
        rb"<!doctype[^>]*>", data[:2000], re.I
    )
    at = head.end() if head else 0
    token = secrets.token_urlsafe(24)
    pages[token] = data[:at] + style + data[at:]
    output = os.path.join(folder, "document.pdf")
    hand_over(folder)
    try:
        # Served over HTTP, not opened as a file, so a page cannot embed this machine's files.
        # Everything except this one address goes to a proxy that does not exist: no network.
        run(
            [
                "chromium-headless-shell",
                "--no-sandbox",
                "--disable-gpu",
                "--disable-dev-shm-usage",
                "--no-zygote",
                "--renderer-process-limit=1",
                "--disable-extensions",
                "--disable-background-networking",
                "--proxy-server=http://127.0.0.1:9",
                f"--proxy-bypass-list=<-loopback>;127.0.0.1:{PORT}",
                f"--user-data-dir={folder}/chrome",
                "--no-pdf-header-footer",
                f"--print-to-pdf={output}",
                f"http://127.0.0.1:{PORT}/print/{token}",
            ],
            folder,
        )
    finally:
        pages.pop(token, None)
    return output


ROUTES = {
    "/forms/libreoffice/convert": convert_office,
    "/forms/pdfengines/convert": convert_pdfa,
    "/forms/chromium/convert/html": convert_html,
}


def html_type(page):
    """UTF-8 unless the page names its own encoding or is clearly something else."""
    if not re.search(rb"charset", page[:2048], re.I):
        try:
            page.decode("utf-8")
            return "text/html; charset=utf-8"
        except UnicodeDecodeError:
            pass
    return "text/html"


def parse_form(content_type, body):
    """The uploaded file (name, bytes) and the text fields of a multipart form."""
    message = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(
        b"Content-Type: " + content_type.encode("latin-1") + b"\r\n\r\n" + body
    )
    if not message.is_multipart():
        raise Refused(400, "Send a multipart form.")
    upload, fields = None, {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        data = part.get_payload(decode=True) or b""
        if name == "files" and upload is None:
            upload = (os.path.basename(part.get_filename() or ""), data)
        elif name and name != "files":
            fields[name] = data.decode("utf-8", "replace")
    if upload is None:
        raise Refused(400, "No file was sent.")
    return upload, fields


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "omniconvert-office"
    sys_version = ""
    timeout = 60

    def answer(self, status, body, content_type="text/plain; charset=utf-8", headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self.answer(200, b'{"status":"up"}', "application/json")
        if self.path.startswith("/print/") and self.client_address[0] == "127.0.0.1":
            page = pages.get(self.path.removeprefix("/print/"))
            if page is not None:
                # No scripts, frames or plugins. (Chromium's own "scripts off" switch also stops
                # --print-to-pdf.)
                policy = "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'"
                return self.answer(200, page, html_type(page), {"Content-Security-Policy": policy})
        return self.answer(404, b"Not found")

    do_HEAD = do_GET

    def do_POST(self):
        started = time.monotonic()
        status, kind = 500, ROUTES.get(self.path)
        try:
            given = self.headers.get("Authorization", "")
            if not hmac.compare_digest(given.encode(), f"Bearer {KEY}".encode()):
                self.close_connection = True
                raise Refused(401, "Not allowed.")
            if kind is None:
                self.close_connection = True
                raise Refused(404, "Not found")
            if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
                body = self.read_chunks()
            else:
                length = int(self.headers.get("Content-Length") or 0)
                if length > MAX_BYTES + 65536:
                    self.close_connection = True
                    raise Refused(413, "The file is too large for this server.")
                body = self.rfile.read(length)
            (name, data), fields = parse_form(self.headers.get("Content-Type", ""), body)
            del body
            # A second job waits its turn, but not for ever: the worker tries again.
            if not one_at_a_time.acquire(timeout=TIMEOUT):
                raise Refused(503, "Busy")
            try:
                with tempfile.TemporaryDirectory(prefix="oc-", ignore_cleanup_errors=True) as folder:
                    output = kind(folder, name, data, fields)
                    if not os.path.isfile(output) or os.path.islink(output):
                        raise Refused(400, "The document could not be converted.")
                    with open(output, "rb") as file:
                        result = file.read()
            finally:
                one_at_a_time.release()
            status = 200
            self.answer(200, result, "application/pdf")
        except Refused as error:
            status = error.status
            self.answer(status, str(error).encode())
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except Exception as error:  # never the document's content in the log
            print(f"error {type(error).__name__}", file=sys.stderr, flush=True)
            self.close_connection = True
            self.answer(500, b"Conversion failed")
        finally:
            seconds = time.monotonic() - started
            print(f"{self.path.split('?')[0][:60]} {status} {seconds:.1f}s", flush=True)

    def read_chunks(self):
        body = bytearray()
        while True:
            size = int(self.rfile.readline(64).split(b";")[0], 16)
            if size < 0 or len(body) + size > MAX_BYTES + 65536:
                self.close_connection = True
                raise Refused(413, "The file is too large for this server.")
            body += self.rfile.read(size)
            self.rfile.readline(8)
            if size == 0:
                return bytes(body)

    def log_message(self, *_args):
        pass


if __name__ == "__main__":
    if len(KEY) < 16:
        sys.exit("Set OFFICE_ENGINE_KEY (at least 16 characters).")
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    print(f"office engine on {PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
