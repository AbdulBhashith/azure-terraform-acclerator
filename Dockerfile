# Stage 1: Build Go HCL AST Engine
FROM golang:1.24-alpine AS go-builder
WORKDIR /src/engines/hcl-engine
COPY engines/hcl-engine/go.mod engines/hcl-engine/go.sum ./
RUN go mod download
COPY engines/hcl-engine/ ./
RUN go build -o /out/hcl-engine ./cmd/hcl-engine

# Stage 2: Build Node.js workspaces (shared, api, web)
FROM node:24-alpine AS node-builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci

COPY packages/ ./packages/
COPY apps/ ./apps/
RUN npm --workspace=@tfai/shared run build \
 && npm --workspace=@tfai/api run build \
 && npm --workspace=@tfai/web run build

# Stage 3: Runtime image
FROM node:24-alpine AS runtime
RUN apk add --no-cache git
WORKDIR /app

COPY --from=node-builder /app/package.json /app/package-lock.json ./
COPY --from=node-builder /app/node_modules ./node_modules
COPY --from=node-builder /app/packages ./packages
COPY --from=node-builder /app/apps ./apps
COPY --from=go-builder /out/hcl-engine /app/engines/hcl-engine/bin/hcl-engine

COPY catalog/ ./catalog/
COPY templates/ ./templates/
COPY docs/ ./docs/

ENV NODE_ENV=production
EXPOSE 4000 5173
