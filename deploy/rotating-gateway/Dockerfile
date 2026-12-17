FROM node:22-bookworm-slim
WORKDIR /app
COPY --chown=node:node scripts/rotating-gateway.mjs ./rotating-gateway.mjs
USER node
CMD ["node", "/app/rotating-gateway.mjs"]
