FROM node:24.4.1-alpine3.22
WORKDIR /app
COPY package.json server.mjs ./
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
