import {
  META_GRAPH_API,
  MetaTokenResponse,
  MetaLongLivedTokenResponse,
  InstagramAccount,
  FacebookPage,
  MetaUserInfo
} from "./meta.types"

export async function exchangeCodeForToken(
  code: string,
  redirectUri: string,
  clientId: string,
  clientSecret: string,
  provider: "instagram" | "facebook"
): Promise<MetaTokenResponse> {
  const tokenUrl = provider === "instagram"
    ? "https://api.instagram.com/oauth/access_token"
    : `${META_GRAPH_API}/oauth/access_token`

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  })

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    throw new Error((error as any).error_message || (error as any).error?.message || "Token olishda xatolik")
  }

  return response.json()
}

export async function exchangeForLongLivedToken(
  shortLivedToken: string,
  clientSecret: string,
  provider: "instagram" | "facebook"
): Promise<MetaLongLivedTokenResponse> {
  const clientId = provider === "instagram"
    ? process.env.INSTAGRAM_APP_ID
    : process.env.FACEBOOK_APP_ID

  const url = new URL(`${META_GRAPH_API}/oauth/access_token`)
  url.searchParams.set("grant_type", "fb_exchange_token")
  url.searchParams.set("client_id", clientId || "")
  url.searchParams.set("client_secret", clientSecret)
  url.searchParams.set("fb_exchange_token", shortLivedToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    throw new Error((error as any).error?.message || "Long-lived token olishda xatolik")
  }

  return response.json()
}

export async function getInstagramBusinessAccounts(
  accessToken: string
): Promise<{ pages: FacebookPage[]; instagramAccounts: InstagramAccount[] }> {
  const pagesUrl = new URL(`${META_GRAPH_API}/me/accounts`)
  pagesUrl.searchParams.set("fields", "id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}")
  pagesUrl.searchParams.set("access_token", accessToken)

  const response = await fetch(pagesUrl.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    throw new Error((error as any).error?.message || "Pages olishda xatolik")
  }

  const data = await response.json() as { data: FacebookPage[] }
  const pages = data.data || []

  const instagramAccounts: InstagramAccount[] = pages
    .filter(page => page.instagram_business_account)
    .map(page => ({
      id: page.instagram_business_account!.id,
      username: page.instagram_business_account!.username,
      pageId: page.id,
      pageName: page.name,
      pageAccessToken: page.access_token,
    })) as unknown as InstagramAccount[]

  return { pages, instagramAccounts }
}

export async function getFacebookPages(accessToken: string): Promise<FacebookPage[]> {
  const url = new URL(`${META_GRAPH_API}/me/accounts`)
  url.searchParams.set("fields", "id,name,access_token")
  url.searchParams.set("access_token", accessToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    throw new Error((error as any).error?.message || "Pages olishda xatolik")
  }

  const data = await response.json() as { data: FacebookPage[] }
  return data.data || []
}

export async function getMetaUserInfo(accessToken: string): Promise<MetaUserInfo> {
  const url = new URL(`${META_GRAPH_API}/me`)
  url.searchParams.set("fields", "id,name")
  url.searchParams.set("access_token", accessToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    throw new Error((error as any).error?.message || "User info olishda xatolik")
  }

  return response.json()
}

export function buildInstagramOAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const scopes = [
    "instagram_basic",
    "instagram_manage_messages",
    "pages_show_list",
    "pages_messaging",
    "pages_read_engagement",
  ].join(",")

  const url = new URL("https://www.facebook.com/v21.0/dialog/oauth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)

  return url.toString()
}

export function buildFacebookOAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const scopes = [
    "pages_messaging",
    "pages_show_list",
    "pages_read_engagement",
    "pages_manage_metadata",
  ].join(",")

  const url = new URL("https://www.facebook.com/v21.0/dialog/oauth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)

  return url.toString()
}
