FROM node:24.19.0-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace

# Install pinned Pi coding agent without running install scripts
RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0

# Verify pinned versions
RUN node --version && python3 --version && pi --version

CMD ["sleep", "infinity"]
