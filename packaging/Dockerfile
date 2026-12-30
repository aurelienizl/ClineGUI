FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates xvfb xauth libgtk-3-0 libnss3 libasound2 libgbm1 libnotify4 libxss1 libxtst6 libatspi2.0-0 fonts-dejavu-core git ripgrep fakeroot dpkg-dev rpm p7zip-full xz-utils && rm -rf /var/lib/apt/lists/*
COPY --from=golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f /usr/local/go /usr/local/go
ENV PATH="/usr/local/go/bin:${PATH}"
ENV GOMODCACHE=/opt/go-mod EXTENSION_BUILD_CACHE=/opt/extensions
COPY . /tmp/extensions/
RUN cd /tmp/extensions && go mod download && node build.mjs preload
ARG HOST_UID=1000
RUN getent passwd "$HOST_UID" >/dev/null || usermod -u "$HOST_UID" node
ENV HOME=/tmp
USER node
WORKDIR /workspace
