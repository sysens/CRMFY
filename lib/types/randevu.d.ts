declare module 'randevu-types' {
  export interface ApplicationData {
    basvuruNo: string;
    cepTelefonu: string;
    eposta: string;
    yabanciKimlikNo: string;
    pasaportBelgeNo: string;
  }

  export interface HttpResponse {
    statusCode: number;
    headers: Record<string, string | string[] | undefined>;
    body: Buffer;
  }

  export interface CookieStore {
    [key: string]: string;
  }

  export interface OpenRouterMessage {
    role: 'user' | 'assistant' | 'system';
    content: Array<{
      type: 'text' | 'image_url';
      text?: string;
      image_url?: {
        url: string;
      };
    }>;
  }

  export interface OpenRouterRequest {
    model: string;
    messages: OpenRouterMessage[];
    max_tokens: number;
  }

  export interface OpenRouterResponse {
    choices: Array<{
      message: {
        content: string;
      };
    }>;
    error?: {
      message: string;
    };
  }

  export interface LoginResponse {
    donusDegerleri?: {
      devamEdebilir: boolean;
    };
    result?: {
      donusDegerleri?: {
        devamEdebilir: boolean;
      };
    };
    errors?: {
      captchaInputText?: string[];
    };
  }

  export interface ApplicationStatus {
    holat?: string;
    ikametIzniTuru?: string;
    muddat?: string;
    pttBarkod?: string;
  }
}
