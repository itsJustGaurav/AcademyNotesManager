FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src
RUN mkdir -p /data/videos \
  && chown -R node:node /app /data/videos

ENV VIDEO_DIR=/data/videos
EXPOSE 5000
USER node
CMD ["npm", "start"]
