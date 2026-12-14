import { createClient } from "@supabase/supabase-js";

import { createPortfolioClient } from "./portfolioClient";

export const isPortfolio = new URLSearchParams(window.location.search).get("portfolio") === "1";
const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

export const supabase = isPortfolio
  ? createPortfolioClient()
  : supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

export async function readVisitCounts(day) {
  const read = async (path) => {
    const response = await fetch(supabaseUrl + "/rest/v1/" + path, {
      headers: { apikey: supabaseAnonKey },
      credentials: "omit",
    });
    if (!response.ok) throw new Error("방문 통계를 불러오지 못했습니다.");
    return (await response.json())[0]?.count;
  };
  const [today, total] = await Promise.all([
    read("visit_daily?select=count&day=eq." + day),
    read("visit_total?select=count&id=eq.1"),
  ]);
  if (total == null) throw new Error("방문 통계 비공개");
  return [Number(today ?? 0), Number(total)];
}
