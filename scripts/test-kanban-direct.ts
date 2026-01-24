// Test kanban API directly
async function main() {
  console.log('🧪 Testing Kanban API directly...\n')

  const pipelineId = 'cmkdyyqdk0005fxpk252b19am'
  const url = `http://localhost:3000/api/deals/kanban?pipelineId=${pipelineId}&showClosed=false`

  console.log(`Fetching: ${url}\n`)

  try {
    const res = await fetch(url, {
      headers: {
        'Cookie': 'next-auth.session-token=your-session-token-here'
      }
    })

    if (!res.ok) {
      console.error(`❌ HTTP ${res.status}: ${res.statusText}`)
      return
    }

    const data = await res.json()
    
    console.log('📊 API Response:')
    console.log('============================================================')
    console.log(JSON.stringify(data, null, 2))

    interface KanbanColumn {
      id: string
      name: string
      color: string
      stageType: string
      deals?: { id: string }[]
    }

    if (data.columns) {
      console.log(`\n✓ Found ${data.columns.length} columns`)
      data.columns.forEach((col: KanbanColumn, idx: number) => {
        console.log(`\n${idx + 1}. ${col.name}`)
        console.log(`   ID: ${col.id}`)
        console.log(`   Color: ${col.color}`)
        console.log(`   Stage Type: ${col.stageType}`)
        console.log(`   Deals: ${col.deals?.length || 0}`)
      })
    }

    console.log('\n✅ Test complete!')
  } catch (err) {
    console.error('❌ Error:', err)
  }
}

main()
