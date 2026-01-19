FROM oven/bun:latest

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y openssl libssl-dev && rm -rf /var/lib/apt/lists/*

# Copy configuration files
COPY package.json bun.lock ./

# Install dependencies
RUN bun install --production

# Copy prisma schema and generate client
COPY prisma ./prisma
RUN bunx prisma generate

# Copy source code
COPY lib ./lib
COPY workers ./workers

EXPOSE 3001

# Run the WhatsApp microservice using bun directly
CMD ["bun", "run", "workers/whatsapp-service.ts"]
