FROM node:22-alpine
WORKDIR /app
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev
COPY server ./server
ENV PORT=8080 NODE_ENV=production LEGACY_KEYS=off
EXPOSE 8080
WORKDIR /app/server
CMD ["node","server.js"]
