module.exports = {
  apps: [
    {
      name: "crmfy-web",
      cwd: "/var/www/EduCRM/current",
      env_file: ".env",
      script: "bun",
      args: "run start:runtime",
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
        WHATSAPP_SERVICE_URL: "http://127.0.0.1:3001",
        NODE_OPTIONS:
          "--require @opentelemetry/auto-instrumentations-node/register",
        OTEL_SERVICE_NAME: "crmfy-web",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=crmfy,deployment.environment=production",
      },
    },
    {
      name: "crmfy-telegram-service",
      cwd: "/var/www/EduCRM/current/telegram-service",
      env_file: "/var/www/EduCRM/current/telegram-service/.env",
      
      // JS entrypoint
      script: "dist/server.js",

      // Node interpreter
      interpreter: "node",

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
        OTEL_SERVICE_NAME: "crmfy-telegram-service",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=crmfy,deployment.environment=production",
      },
    },
    {
      name: "crmfy-whatsapp-service",
      cwd: "/var/www/EduCRM/current",
      env_file: ".env",
      script: "bun",
      args: "run whatsapp-service:runtime",
      interpreter: "none",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1500M",
      time: true,
      env: {
        NODE_ENV: "production",
        PORT: "3001",
        NODE_OPTIONS:
          "--require @opentelemetry/auto-instrumentations-node/register",
        OTEL_SERVICE_NAME: "crmfy-whatsapp-service",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=crmfy,deployment.environment=production",
      },
    },
    {
      name: "crmfy-worker",
      cwd: "/var/www/EduCRM/current",
      env_file: ".env",
      script: "bun",
      args: "run worker:runtime",
      interpreter: "none",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1500M",
      time: true,
      env: {
        NODE_ENV: "production",
        NODE_OPTIONS:
          "--require @opentelemetry/auto-instrumentations-node/register",
        OTEL_SERVICE_NAME: "crmfy-worker",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_RESOURCE_ATTRIBUTES:
          "service.namespace=crmfy,deployment.environment=production",
      },
    },
  ],
}
