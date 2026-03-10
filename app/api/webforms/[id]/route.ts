import { Prisma, Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAppUrlBase } from "@/lib/server/app-url"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { requireRole } from "@/lib/server/tenant"
import { validateCsrfToken } from "@/lib/server/csrf"

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  fieldsJson: z.array(z.object({
    key: z.string(),
    label: z.string(),
    type: z.enum(["text", "email", "phone", "textarea"]),
    required: z.boolean().optional(),
  })).optional(),
  enabled: z.boolean().optional(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { id } = await params

  const webform = await prisma.webform.findFirst({
    where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    include: { pipeline: true, stage: true, _count: { select: { submissions: true } } },
  })

  if (!webform) {
    return NextResponse.json({ error: "Webform not found" }, { status: 404 })
  }

  let embedSnippet: string
  let iframeSnippet: string
  try {
    embedSnippet = generateEmbedSnippet(webform.id)
    iframeSnippet = generateIframeSnippet(webform.id)
  } catch (err) {
    const message = err instanceof Error ? err.message : "APP_URL must be set for embeds"
    return NextResponse.json({ error: message }, { status: 500 })
  }

  return NextResponse.json({ webform, embedSnippet, iframeSnippet })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

    const { id } = await params
  
    const existing = await prisma.webform.findFirst({
      where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!existing) {
      return NextResponse.json({ error: "Webform not found" }, { status: 404 })
    }
  
    const parsed = updateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
    }
  
    const { pipelineId, stageId, ...rest } = parsed.data
  
    if (pipelineId) {
      const pipeline = await prisma.pipeline.findFirst({
        where: { id: pipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!pipeline) {
        return NextResponse.json({ error: "Pipeline not found" }, { status: 404 })
      }
    }
  
    if (stageId) {
      const targetPipelineId = pipelineId || existing.pipelineId
      const stage = await prisma.stage.findFirst({
        where: { id: stageId, pipelineId: targetPipelineId, workspaceId: auth.workspace.id, deletedAt: null },
      })
      if (!stage) {
        return NextResponse.json({ error: "Stage not found" }, { status: 404 })
      }
    }
  
    const webform = await prisma.webform.update({
      where: { id },
      data: { ...rest, pipelineId, stageId } as Prisma.WebformUpdateInput,
      include: { pipeline: true, stage: true },
    })
  
    return NextResponse.json({ webform })
  }
  
  export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    try {
      requireRole(auth, Role.admin)
    } catch {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
    }
  
    const { id } = await params
  
    const existing = await prisma.webform.findFirst({
      where: { id, workspaceId: auth.workspace.id, deletedAt: null },
    })
    if (!existing) {
      return NextResponse.json({ error: "Webform not found" }, { status: 404 })
    }
  
    await prisma.webform.update({
      where: { id },
      data: { deletedAt: new Date() }
    })
  
    return NextResponse.json({ success: true })
  }

function requireAppUrl() {
  const base = getAppUrlBase()
  if (!base) {
    throw new Error("APP_URL must be configured to generate webform embed code")
  }
  return base
}

function generateEmbedSnippet(webformId: string): string {
  const appUrl = requireAppUrl()
  return `<!-- CRM Webform Embed -->
<div id="crm-webform-${webformId}"></div>
<script>
(function() {
  var formId = "${webformId}";
  var baseUrl = "${appUrl}";
  var container = document.getElementById("crm-webform-" + formId);
  if (!container) return;

  function renderStatus(message, type) {
    var status = document.createElement("div");
    status.style.cssText = "margin-top:12px;padding:10px 12px;border-radius:10px;font-size:14px;line-height:1.4;";
    if (type === "success") {
      status.style.background = "#ecfdf3";
      status.style.border = "1px solid #86efac";
      status.style.color = "#166534";
    } else {
      status.style.background = "#fef2f2";
      status.style.border = "1px solid #fca5a5";
      status.style.color = "#991b1b";
    }
    status.textContent = message;
    return status;
  }
  
  fetch(baseUrl + "/api/public/webforms/" + formId)
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (!data.webform || !data.submissionToken) return;
      var submissionToken = data.submissionToken;
      var form = document.createElement("form");
      form.style.cssText = "max-width:400px;font-family:system-ui;";
      var submitStatus = null;
      
        data.webform.fieldsJson.forEach(function(field) {
          var wrapper = document.createElement("div");
          wrapper.style.marginBottom = "12px";
          
          var label = document.createElement("label");
          label.textContent = field.label + (field.required ? " *" : "");
          label.style.cssText = "display:block;margin-bottom:4px;font-weight:500;";
          wrapper.appendChild(label);
          
          var input;
          if (field.type === "textarea") {
            input = document.createElement("textarea");
            input.rows = 3;
          } else {
            input = document.createElement("input");
            input.type = field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text";
          }
          input.name = field.key;
          input.required = field.required || false;
          input.style.cssText = "width:100%;padding:8px;border:1px solid #ccc;border-radius:4px;box-sizing:border-box;";
          wrapper.appendChild(input);
          form.appendChild(wrapper);
        });

        // Spam protection (Honeypot)
        var hp = document.createElement("input");
        hp.type = "text";
        hp.name = "_hp_";
        hp.style.display = "none";
        hp.tabIndex = -1;
        hp.autocomplete = "off";
        form.appendChild(hp);
        
        var btn = document.createElement("button");
      btn.type = "submit";
      btn.textContent = "Submit";
      btn.style.cssText = "background:#2563eb;color:white;padding:10px 20px;border:none;border-radius:4px;cursor:pointer;";
      form.appendChild(btn);
      
      form.addEventListener("submit", function(e) {
        e.preventDefault();
        var formData = new FormData(form);
        var payload = {};
        formData.forEach(function(v, k) { payload[k] = v; });
        if (submitStatus) {
          submitStatus.remove();
          submitStatus = null;
        }
        btn.disabled = true;
        btn.style.opacity = "0.7";
        btn.textContent = "Yuborilmoqda...";
        
        fetch(baseUrl + "/api/public/webforms/" + formId + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({}, payload, { _wfToken: submissionToken }))
        })
        .then(function(r) { return r.json(); })
          .then(function(result) {
            if (result.success) {
              container.innerHTML = "";
              container.appendChild(renderStatus("Thank you! We will be in touch soon.", "success"));
            } else {
              submitStatus = renderStatus(result.error || "Submission failed", "error");
              form.appendChild(submitStatus);
            }
          })
        .catch(function() {
          submitStatus = renderStatus("Network error", "error");
          form.appendChild(submitStatus);
        })
        .finally(function() {
          btn.disabled = false;
          btn.style.opacity = "1";
          btn.textContent = "Submit";
        });
      });
      
      container.appendChild(form);
    });
})();
</script>`
}

function generateIframeSnippet(webformId: string): string {
  const appUrl = requireAppUrl()
  return `<iframe src="${appUrl}/webforms/${webformId}" width="100%" height="500px" frameborder="0" style="border:none;overflow:hidden;"></iframe>`
}
