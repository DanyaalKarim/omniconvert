# OmniConvert Office engine — Tier A (OC-SRS-001 v1.1 CR-11, Appendix D.3).
# Gotenberg 8 runs LibreOffice headless. This image adds the font pack the SRS requires so
# documents keep their layout: metric-compatible replacements for Microsoft fonts (Carlito for
# Calibri, Caladea for Cambria, Liberation for Arial / Times New Roman / Courier New), plus Noto
# (incl. Nastaliq Urdu and Sans Arabic) and DejaVu. Microsoft's own fonts are added only if
# licensed, by copying them into fonts/ next to this file.
ARG GOTENBERG_VERSION=8
FROM gotenberg/gotenberg:${GOTENBERG_VERSION}

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      fonts-crosextra-carlito \
      fonts-crosextra-caladea \
      fonts-liberation \
      fonts-liberation2 \
      fonts-dejavu-core \
      fonts-noto-core \
      fonts-noto-extra \
 && rm -rf /var/lib/apt/lists/*

# Licensed extra fonts (optional): any .ttf/.otf placed in docker/gotenberg/fonts/.
COPY fonts/ /usr/local/share/fonts/omniconvert/
RUN fc-cache -f

USER gotenberg
