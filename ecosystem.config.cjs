module.exports = {
  apps: [
    {
      name: "educrm-web",
      cwd: ".",
      env_file: ".env",
      script: "bun",
      args: "run start",
      interpreter: "none",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "2500M",
      time: true,
      env: {
        NODE_ENV: "production",
        PORT: "3000",
        TELEGRAM_SERVICE_URL: "http://127.0.0.1:3002",
        NODE_OPTIONS:
          "--require @opentelemetry/auto-instrumentations-node/register",
        OTEL_SERVICE_NAME: "educrm-web",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=educrm,deployment.environment=production",
      },
    },
    {
      name: "educrm-telegram-service",
      cwd: "./telegram-service",
      env_file: "./telegram-service/.env",
      script: "node",
      args: "dist/server.js",
      interpreter: "none",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1500M",
      time: true,
      env: {
        NODE_ENV: "production",
        PORT: "3002",
        NODE_OPTIONS:
          "--require @opentelemetry/auto-instrumentations-node/register",
        OTEL_SERVICE_NAME: "educrm-telegram-service",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=educrm,deployment.environment=production",
      },
    },
  ],
}
