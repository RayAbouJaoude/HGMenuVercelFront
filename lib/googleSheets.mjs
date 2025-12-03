// lib/googleSheets.mjs
import { google } from "googleapis";

// ⚠️ HARD-CODED CREDENTIALS – ONLY OK IN A PRIVATE REPO.
const SERVICE_ACCOUNT = {
  type: "service_account",
  project_id: "plexy-247120",
  private_key_id: "0aac17a48a0079c9a52985e19f495df7d8658a22",
  private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDe5uivSuvgO32x\nG0ctQMMcQvGxrdoZ453J/EpZn2Gf4cdf/hWG71n1XaNTyQ4Y8xS9ZrHf+Qk+wKlu\nWDw+GsVDvnq7Z1h/AUyZ2CKejs5SR8/cOP+ZBI+rpSOFkFFg0k78WIEYbOC25ePu\nrayB46DuXw+24HsOPXw9OQyjKBvr29yW2TjIrY3sc11uKZs4e525v1z7ZbQiLn/N\nuoeSrTp8C+T0ZshFhu7t+/cHvtKqMe3ixqbPWafWh2ZktQVNxJKXvQrQlB5bVXm9\nwMMXAj2A3GlCIdCV1AOrAgZeFeIQ36iO+CQhPJHgeZLUhoqndeI8sWDqFOpOSoD3\n9gv8BR0dAgMBAAECggEAHgxlSjownZAPg+hQOky8cKsin2f3Gp3ZV9ETqczHUZET\nekCLoN7T0vSuT51vMdRVE6pMKMwO37+Dp60r49hiht0e+PP31Vk0vRmKozLPo/5r\nyj2B0VwwzPwMU5VOrx1yyehZcNQ+n9FSXorZkkIAIBo/CVFuLU+DF9LAvh7qUqtW\nuNaSwgRKVKQGZ8E5rY8mgH0OEnZoGE1jE8TtICQ/kNGJ4CfROqtj0Po/YnPDHRDa\nDWcIpdLvWOjp6YRG5FkUa5nFIgyP6XyA2ISO4SB38Znj7HbwOKgKQY8orHfmq0M+\nlf1m+Qu/vn9tdkvh36j6JIB/8zW//OmrXcB2F7438QKBgQD3xsA0BDzNq1tKo+ch\nsZvQFKzJEf5P4ejklNkwvG12N5nUgw8XMk9hcgPzSNo17OVGXeEKZ9eIjMCQsFL3\nbfnNM4mhwd2SooWlrKgm78/LKxkjolmJLxZ5oLEJ0pXmKh4O7L+vu+d7cySc7V37\nZkKQQFroqao7Tq74mzoHI+/bbQKBgQDmTM+rSueHr9qEze+W5L3ExiPs+kpgkn5C\nRGBlmw+fnDR/gQU+EVoQZ2LrjUCGFbcGDCvP8XDy3U9mHGczPjSdSGC8wQkzzHIj\nRfz9ud+JHaIFTswMNtAdnVpNjV++YSt/w+9c0VX2hijlTrQC4Hs1mpTbhNxS2TlA\nNoxmi/8KcQKBgAg8ALM52NN0+Gm4nLvP7T+zEDL2eB8rgNPn5nfqKzEck+4uFNhO\ngbjZUyxIpYfZQZ1fDVWNMeqF0vh8A6XZb83UAqTvjm+LGynwXP4+RgeYfRNkF9mp\nSPPt1TRgXT7y82DHmW87rWu63eKhONhcA6ZLnTnSOagS61mzvu/xz8zZAoGBALSq\n63uwjoQWw/HNcLjKh8kXu9VL4Q9zvRMVex4akB4ht9mTCN7RU/tsb+Dkdgr6fBOF\ndtVxzq7oSUKM47UChtogjqtlMGfvalcbr8YIjEGP+qv5TgAC/C9PYylV0BeVOT/J\nIT2Kh8qXIvwJSxS6sE20EDVKPGHOQaiLYoeMKi8xAoGAIDinw8YgZMIYx4L5TSvT\ngSzII6yjH+bnfOg9hWWoqI0CmweVCVK/sRQSlYsUQSSAXKHfBbqzGDtlJhaCpZrB\nSgtnY7bazYYsWU89EJPecMqHDxCip2mc48rpcV0j1hASQfQ1vtsN/uqLiI6Sa0el\nQ9BCkKT19I2FoLjyO/c8Tls=\n-----END PRIVATE KEY-----\n",
  client_email: "hg-menu-backend@plexy-247120.iam.gserviceaccount.com",
  client_id: "112416207298677218804",
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url:
    "https://www.googleapis.com/robot/v1/metadata/x509/hg-menu-backend%40plexy-247120.iam.gserviceaccount.com",
  universe_domain: "googleapis.com",
};

// From your sheet URL
// https://docs.google.com/spreadsheets/d/THIS_PART_IS_THE_ID/edit...
export const SPREADSHEET_ID = "1aJlCYjWfk388wGP6bnTdYPuxvpS0Yn-03TGzi_ZscW8";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

function getAuthClient() {
  const auth = new google.auth.JWT(
    SERVICE_ACCOUNT.client_email,
    undefined,
    SERVICE_ACCOUNT.private_key,
    SCOPES
  );
  return auth;
}

export async function getSheetsClient() {
  const auth = getAuthClient();
  await auth.authorize();
  const sheets = google.sheets({ version: "v4", auth });
  return sheets;
}
