FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir -p /app/data && chown -R node:node /app
COPY --chown=node:node package.json ./
COPY --chown=node:node public/ public/
COPY --chown=node:node server/ server/
ENV OFFICE_HOST=0.0.0.0 OFFICE_DB_PATH=/app/data/office.sqlite
USER node
EXPOSE 8080
CMD ["node", "server/index.js"]

