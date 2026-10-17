# syntax=docker/dockerfile:1
# Web image: the React build served by nginx, which also proxies /api to the backend.
# Build from the repository root (it needs nginx/): docker build -f frontend/Dockerfile -t smart-bus-web .
FROM node:24-alpine AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_API_BASE_URL=""
ARG VITE_MAP_TILE_URL=""
RUN npm run build

FROM nginx:stable-alpine
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV API_UPSTREAM=http://backend:8080
EXPOSE 80
