'use client'

import 'swagger-ui-react/swagger-ui.css'

import SwaggerUI from 'swagger-ui-react'

import '@/app/docs/swagger-overrides.css'

export function DocsPageClient() {
  return (
    <div className="min-h-screen bg-white">
      <div className="bg-linear-to-r from-blue-600 to-indigo-700 px-6 py-8 text-white">
        <div className="mx-auto max-w-7xl">
          <h1 className="text-3xl font-bold">CRMFY API Documentation</h1>
          <p className="mt-2 text-blue-100">Education CRM tizimi uchun RESTful API dokumentatsiyasi</p>
        </div>
      </div>
      <div className="swagger-container">
        <SwaggerUI
          url="/api/docs"
          docExpansion="list"
          defaultModelsExpandDepth={-1}
          displayRequestDuration
          filter
          showExtensions
          showCommonExtensions
          tryItOutEnabled={false}
        />
      </div>
    </div>
  )
}
