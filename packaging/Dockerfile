FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ xvfb xauth libgtk-3-0 libnss3 libasound2 libgbm1 libnotify4 libxss1 libxtst6 libatspi2.0-0 fonts-dejavu-core git ripgrep fakeroot dpkg-dev rpm p7zip-full && rm -rf /var/lib/apt/lists/*
ENV HOME=/tmp
USER node
WORKDIR /workspace
