export const META_GRAPH_API = "https://graph.facebook.com/v21.0"

export interface MetaTokenResponse {
  access_token: string
  token_type: string
  expires_in?: number
}

export interface MetaLongLivedTokenResponse {
  access_token: string
  token_type: string
  expires_in: number
}

export interface InstagramAccount {
  id: string
  username: string
  name?: string
  profile_picture_url?: string
  pageId?: string
  pageName?: string
  pageAccessToken?: string
}

export interface FacebookPage {
  id: string
  name: string
  access_token: string
  instagram_business_account?: {
    id: string
    username: string
  }
}

export interface MetaUserInfo {
  id: string
  name: string
}

export interface MetaErrorResponse {
  error_message?: string
  error?: {
    message?: string
    code?: number
  }
}

export interface MetaMessageAttachment {
  type: string
  payload: {
    url?: string
  }
}
