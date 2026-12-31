FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_RSYA_BLOCK_ID
ENV VITE_RSYA_BLOCK_ID=$VITE_RSYA_BLOCK_ID
RUN npm run build
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY server.js store.js ./
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data PUBLIC_ORIGIN=https://qr.sorokintech.ru
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.js"]
