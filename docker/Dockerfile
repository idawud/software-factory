# The image for repos that run in a container. Add the languages and tools your repos need,
# then press "Build image" in Settings.
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git ripgrep python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code @openai/codex opencode-ai

# Logins are kept in a Docker volume that is mounted here.
RUN mkdir -p /home/agent && chmod 777 /home/agent
RUN git config --system --add safe.directory '*'
ENV HOME=/home/agent
USER node
WORKDIR /work
