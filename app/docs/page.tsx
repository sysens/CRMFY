'use client'

import './swagger-overrides.css'
import SwaggerUI from 'swagger-ui-react'
import 'swagger-ui-react/swagger-ui.css'

/**
 * Swagger UI sahifasi
 * /docs URL da API dokumentatsiyasini ko'rsatadi
 */
export default function DocsPage() {
  return (
    <div className="min-h-screen bg-white">
      <div className="bg-linear-to-r from-blue-600 to-indigo-700 px-6 py-8 text-white">
        <div className="max-w-7xl mx-auto">
          <h1 className="text-3xl font-bold">CRMFY API Documentation</h1>
          <p className="mt-2 text-blue-100">
            Education CRM tizimi uchun RESTful API dokumentatsiyasi
          </p>
        </div>
      </div>
      <div className="swagger-container">
        <SwaggerUI 
          url="/api/docs" 
          docExpansion="list"
          defaultModelsExpandDepth={-1}
          displayRequestDuration={true}
          filter={true}
          showExtensions={true}
          showCommonExtensions={true}
          tryItOutEnabled={false}
        />
      </div>
    </div>
  )
}
