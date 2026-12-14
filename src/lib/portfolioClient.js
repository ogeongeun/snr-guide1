// The portfolio uses the same pages, with a tab-local store and no auth token.
const storageKey = "snr.portfolio.v1";
const user = { id: "demo-user", email: "demo@example.invalid" };
const guild = { id: 1, name: "체험 길드", leader_user_id: user.id };
const created = new Date().toISOString();

function seed() {
  const profiles = [user.id, "guide"].map((id, index) => ({
    user_id: id, nickname: index ? "길드원" : "체험자",
    guild: guild.name, guild_id: guild.id, created_at: created,
  }));
  return {
    profiles, guilds: [guild],
    guild_members: profiles.map(p => ({
      user_id: p.user_id, guild_id: guild.id, created_at: created,
      role: p.user_id === user.id ? "leader" : "member",
    })),
    community_posts: [
      { id: 1, category: "공지", pinned: true, title: "체험 길드에 오신 걸 환영합니다",
        content: "공략을 둘러보고 글과 댓글을 남겨보세요. 체험 기록은 지금 열어둔 탭에만 저장됩니다.",
        author_id: user.id, created_at: created, view_count: 0 },
      { id: 2, category: "질문", pinned: false, title: "카일 공덱 상대로 어떤 스킬부터 쓰세요?",
        content: "속공에서 졌을 때 순서가 궁금합니다.", author_id: "guide", created_at: created, view_count: 0 },
    ],
    community_comments: [{ id: 1, post_id: 2, author_id: user.id, created_at: created,
      content: "길드전 카운터에서 상대 방어팀과 스킬 순서를 확인해 보세요." }],
    community_post_likes: [], community_post_dislikes: [], guild_offense_counters: [],
  };
}

export function createPortfolioClient() {
  let db;
  try { db = JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
  if (!db) db = seed();
  function persist() {
    try { sessionStorage.setItem(storageKey, JSON.stringify(db)); } catch {
      // Embedded browsers may only permit in-memory changes.
    }
  }
  function add(table, values) {
    const rows = db[table] ??= [];
    const id = rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
    const row = { id, created_at: new Date().toISOString(), ...values };
    rows.push(row);
    return row;
  }
  function project(table, row) {
    const result = { ...row };
    if (row.author_id) result.profiles = db.profiles.find(p => p.user_id === row.author_id);
    if (table === "community_posts") {
      result.community_comments = [{ count: db.community_comments.filter(c => c.post_id === row.id).length }];
      result.like_count = db.community_post_likes.filter(l => l.post_id === row.id).length;
      result.dislike_count = db.community_post_dislikes.filter(l => l.post_id === row.id).length;
      result.view_count ??= 0;
    }
    if (table === "community_comments") result.community_posts = db.community_posts.find(p => p.id === row.post_id);
    return result;
  }
  function from(table) {
    const filters = [];
    const sorts = [];
    let single = false;
    let limit = Infinity;
    let operation = "read";
    let values;
    function execute() {
      const rows = db[table] ??= [];
      let matches = rows.filter(row => filters.every(check => check(row)));
      if (operation === "insert" || operation === "upsert") {
        matches = [values].flat().map(value => {
          if (operation === "upsert") {
            const existing = rows.find(row => value.id != null ? row.id === value.id :
              value.user_id && row.user_id === value.user_id);
            if (existing) return Object.assign(existing, value);
          }
          return add(table, value);
        });
      } else if (operation === "update") {
        matches.forEach(row => Object.assign(row, values));
      } else if (operation === "delete") {
        db[table] = rows.filter(row => !matches.includes(row));
      }
      if (operation !== "read") persist();
      matches.sort((a,b) => {
        for (const [field, ascending] of sorts) {
          const left = a[field] ?? 0;
          const right = b[field] ?? 0;
          if (left !== right) return (left > right ? 1 : -1) * (ascending ? 1 : -1);
        }
        return 0;
      });
      const results = matches.slice(0,limit).map(row => project(table,row));
      return { data: single ? results[0] ?? null : results, error: null, count: matches.length };
    }
    const query = {
      select() { return query; },
      insert(input) { operation = "insert"; values = input; return query; },
      upsert(input) { operation = "upsert"; values = input; return query; },
      update(input) { operation = "update"; values = input; return query; },
      delete() { operation = "delete"; return query; },
      eq(key,value) { filters.push(row => String(row[key]) === String(value)); return query; },
      neq(key,value) { filters.push(row => String(row[key]) !== String(value)); return query; },
      is(key,value) { filters.push(row => (row[key] ?? null) === value); return query; },
      in(key,list) { filters.push(row => list.some(value => String(row[key]) === String(value))); return query; },
      ilike(key,pattern) {
        const term = pattern.replace(/^%|%$/g,"").toLowerCase();
        filters.push(row => String(row[key] ?? "").toLowerCase().includes(term));
        return query;
      },
      order(key,{ascending = true} = {}) { sorts.push([key,ascending]); return query; },
      limit(size) { limit = size; return query; },
      single() { single = true; return query; },
      maybeSingle() { single = true; return query; },
      then(resolve,reject) { return Promise.resolve().then(execute).then(resolve,reject); },
    };
    return query;
  }

  async function rpc(name, args = {}) {
    let data;
    if (name === "get_my_guild_members") {
      data = db.guild_members.map(member => ({
        ...member, joined_at: member.created_at,
        nickname: db.profiles.find(p => p.user_id === member.user_id)?.nickname,
      }));
    } else if (name === "community_inc_view") {
      const post = db.community_posts.find(p => p.id === args.p_post_id);
      if (post) post.view_count = (post.view_count || 0) + 1;
    } else if (name === "community_toggle_like" || name === "community_toggle_dislike") {
      const id = args.p_post_id;
      const target = name === "community_toggle_like" ? "community_post_likes" : "community_post_dislikes";
      const mine = r => r.user_id === user.id && r.post_id === id;
      const remove = db[target].some(mine);
      for (const table of ["community_post_likes","community_post_dislikes"]) {
        db[table] = db[table].filter(row => !mine(row));
      }
      if (!remove) add(target,{user_id:user.id,post_id:id});
      data = { ...project("community_posts",{id}), liked:db.community_post_likes.some(mine),
        disliked:db.community_post_dislikes.some(mine) };
    } else if (name === "guild_offense_ensure_json_counter" || name === "guild_offense_vote") {
      const counters = db.guild_offense_counters;
      let row;
      if (name === "guild_offense_ensure_json_counter") {
        row = counters.find(c => c.json_key === args.p_json_key) || add("guild_offense_counters",{
          json_key:args.p_json_key, json_category:args.p_json_category,
          json_team_index:args.p_json_team_index, variant_idx:args.p_variant_idx,
        });
      } else {
        row = counters.find(c => c.id === args.p_counter_id);
        if (!row) return {error:{message:"조합을 찾을 수 없습니다."}};
        const field = args.p_is_win ? "wins" : "losses";
        row[field] = (row[field] || 0) + 1;
      }
      data = { out_counter_id:row.id, out_wins:row.wins || 0, out_losses:row.losses || 0 };
    } else {
      return {data:null,error:{message:"체험 모드에서 지원하지 않는 기능입니다."}};
    }
    persist();
    return { data, error:null };
  }
  return {
    from, rpc,
    auth: {
      getSession: async () => ({ data:{session:{user}}, error:null }),
      getUser: async () => ({ data:{user}, error:null }),
      onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
      signOut: async () => ({error:null}),
    },
  };
}
