FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir -p /data/logs && chown node:node /data/logs
COPY server.js ./
COPY public ./public
USER node
EXPOSE 8000
CMD ["node", "server.js"]
