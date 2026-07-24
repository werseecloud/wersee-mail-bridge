FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
ENV NODE_ENV=production PORT=10000
EXPOSE 10000
USER node
CMD ["node", "server.mjs"]
