FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-chi-sim && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server.mjs ledger.mjs views.mjs style.css ui.js ./
ENV HOST=0.0.0.0 PORT=5179 DATA_DIR=/data TZ=Asia/Shanghai
EXPOSE 5179
CMD ["node","server.mjs"]
