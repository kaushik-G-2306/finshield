# Stage 1: Build React + Vite frontend
FROM node:24-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Production Node v24 runtime (serves both API and built React UI)
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

COPY server/index.mjs server/localAudit.mjs ./server/
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
COPY sample_data ./sample_data

EXPOSE 8080
CMD ["node", "server/index.mjs"]
