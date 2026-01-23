'use client'

import { useEffect, useRef } from 'react'
import SwaggerUI from 'swagger-ui-react'
import 'swagger-ui-react/swagger-ui.css'

/**
 * Swagger UI sahifasi
 * /docs URL da API dokumentatsiyasini ko'rsatadi
 */
export default function DocsPage() {
  return (
    <div className="min-h-screen bg-white">
      <div className="bg-lieaner-to-r from-blue-600 to-indigo-700 text-white py-8 px-6">
        <div className="max-w-7xl mx-auto">
          <h1 className="text-3xl font-bold">EduCRM API Documentation</h1>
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
      <style jsx global>{`
        .swagger-ui .topbar {
          display: none;
        }
        .swagger-ui .info {
          margin: 30px 0;
        }
        .swagger-ui .info .title {
          font-size: 28px;
          color: #1f2937;
        }
        .swagger-ui .info .description {
          font-size: 14px;
          color: #4b5563;
        }
        .swagger-ui .opblock-tag {
          font-size: 16px;
          font-weight: 600;
          border-bottom: 1px solid #e5e7eb;
        }
        .swagger-ui .opblock {
          margin: 0 0 15px 0;
          border-radius: 8px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
        .swagger-ui .opblock .opblock-summary {
          padding: 12px 15px;
        }
        .swagger-ui .opblock.opblock-get {
          background: rgba(97, 175, 254, 0.1);
          border-color: #61affe;
        }
        .swagger-ui .opblock.opblock-post {
          background: rgba(73, 204, 144, 0.1);
          border-color: #49cc90;
        }
        .swagger-ui .opblock.opblock-put {
          background: rgba(252, 161, 48, 0.1);
          border-color: #fca130;
        }
        .swagger-ui .opblock.opblock-delete {
          background: rgba(249, 62, 62, 0.1);
          border-color: #f93e3e;
        }
        .swagger-ui .opblock.opblock-patch {
          background: rgba(80, 227, 194, 0.1);
          border-color: #50e3c2;
        }
        .swagger-ui .btn.execute {
          background-color: #4f46e5;
          border-color: #4f46e5;
        }
        .swagger-ui .btn.execute:hover {
          background-color: #4338ca;
        }
        .swagger-ui table tbody tr td {
          padding: 10px;
        }
        .swagger-ui .model-box {
          background: #f9fafb;
        }
        .swagger-container {
          max-width: 1400px;
          margin: 0 auto;
          padding: 20px;
        }
      `}</style>
    </div>
  )
}
