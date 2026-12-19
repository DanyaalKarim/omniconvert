# Light Office engine for 512 MB hosts (Render free): see server.py and DEPLOYMENT.md §A.5.
# Fonts match docker/gotenberg: metric-compatible replacements for Microsoft's, plus Noto for
# Urdu and Arabic. Build context: this folder.
FROM debian:trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3-minimal \
      libpython3-stdlib \
      libreoffice-writer-nogui \
      libreoffice-calc-nogui \
      libreoffice-impress-nogui \
      libreoffice-draw-nogui \
      chromium-headless-shell \
      fonts-crosextra-carlito \
      fonts-crosextra-caladea \
      fonts-liberation \
      fonts-dejavu-core \
      fonts-noto-core \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --no-create-home --shell /usr/sbin/nologin converter

COPY registrymodifications.xcu /opt/lo-profile/user/
COPY server.py /srv/server.py

# Fill the LibreOffice profile and font caches now, so the first conversion does not have to.
RUN fc-cache -f \
 && echo warm > /tmp/warm.txt \
 && soffice -env:UserInstallation=file:///opt/lo-profile --headless --convert-to pdf --outdir /tmp /tmp/warm.txt \
 && test -s /tmp/warm.pdf \
 && rm -rf /tmp/* \
 && chmod -R a+rX /opt/lo-profile

ENV PYTHONUNBUFFERED=1 PORT=3000
EXPOSE 3000
# The server stays root only to start each converter as the unprivileged "converter" user.
CMD ["python3", "-I", "/srv/server.py"]
