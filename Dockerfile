FROM node:24-bookworm-slim
WORKDIR /app
COPY server.mjs ledger.mjs views.mjs style.css ui.js ./
ENV HOST=0.0.0.0 PORT=5179 DATA_DIR=/data TZ=Asia/Shanghai
EXPOSE 5179
CMD ["node","server.mjs"]
