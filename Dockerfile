# TRADE AI PRO — escritório 3D + motor PAPER num só serviço.
FROM node:22-slim

WORKDIR /app

# dependências primeiro (cache entre builds)
COPY frontend/package.json frontend/package-lock.json frontend/
COPY engine/package.json engine/package-lock.json engine/
RUN npm --prefix frontend ci --no-audit --no-fund \
 && npm --prefix engine ci --omit=dev --no-audit --no-fund

COPY frontend frontend
COPY engine engine

# escritório compilado para falar com o motor no mesmo endereço
RUN npm --prefix frontend run build:engine && rm -rf frontend/node_modules

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    ENGINE_DATA_DIR=/data

WORKDIR /app/engine
# node direto (sem npm) para o motor receber o sinal de parada e salvar a carteira
CMD ["node", "--import", "tsx", "src/main.ts"]
