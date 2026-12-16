# Omega Monte Carlo Lab: one container that serves the dashboard and the API.
# Used by the Hugging Face Space (copy this file into the Space as its Dockerfile).
# Build:  docker build -t monte-carlo-lab -f deploy/Dockerfile .
# Run:    docker run -p 7860:7860 monte-carlo-lab   then open http://localhost:7860

# 1) Get the code and build the dashboard
FROM node:22-slim AS web
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ARG REPO=https://github.com/examinationstation/monte-carlo-lab
ARG REF=main
RUN git clone --depth 1 --branch ${REF} ${REPO} /src
WORKDIR /src/frontend
RUN npm ci --no-audit --no-fund && npm run build && rm -rf node_modules

# 2) Python runtime with the locked packages
FROM python:3.12-slim
RUN useradd -m -u 1000 user
WORKDIR /app
COPY --from=web /src /app
RUN pip install --no-cache-dir -r backend/requirements.lock && chown -R user:user /app
USER user
ENV PORT=7860 PYTHONUNBUFFERED=1
EXPOSE 7860
WORKDIR /app/backend
CMD ["python", "../deploy/serve.py"]
