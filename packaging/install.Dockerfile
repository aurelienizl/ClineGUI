FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends xvfb xauth fonts-dejavu-core
ARG VERSION
COPY cline-gui_${VERSION}_amd64.deb /tmp/
RUN apt-get install -y --no-install-recommends /tmp/cline-gui_*_amd64.deb && \
    test -x /usr/bin/cline-gui && ! ldd -r /opt/ClineGUI/cline-gui | grep -E 'not found|undefined symbol'
USER ubuntu
WORKDIR /workspace
