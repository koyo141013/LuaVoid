FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs ./
RUN mkdir /data && chown node:node /data
USER node
ENV PORT=8787 DATABASE_PATH=/data/access.sqlite
EXPOSE 8787
CMD ["node","server.mjs"]
