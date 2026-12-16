const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const BASE = process.env.BASE || "http://localhost:4010";
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? " | " + detail : ""}`);
}

const ts = Date.now();
const username = `zz_apitest_${ts}`;
const email = `${username}@example.com`;
const password = "secret123";
const newPassword = "secret456";
const dob = "2000-01-01";

async function req(method, url, { token, headers = {}, body, raw } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = `Bearer ${token}`;
  const res = await fetch(BASE + url, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers, raw };
}

(async () => {
  // 1. metrics
  let r = await req("GET", "/metrics");
  check("GET /metrics", r.status === 200);

  // 2. CORS preflight from frontend origin
  r = await req("OPTIONS", "/api/users/fetch-tests", { headers: { Origin: "http://localhost:4000" } });
  check("CORS preflight localhost:4000", r.status === 200 && r.headers.get("access-control-allow-origin") === "http://localhost:4000",
    `acao=${r.headers.get("access-control-allow-origin")}`);

  // 3. signup
  r = await req("POST", "/auth/sign-up", { body: { username, email, password, name: "API Test", class: "10", section: "A", rollNo: "99", dob } });
  check("POST /auth/sign-up", r.status === 201, `status=${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);

  // 4. login
  r = await req("POST", "/auth/login", { body: { username, password } });
  const token = r.data && r.data.Token;
  const cookie = r.headers.get("set-cookie");
  check("POST /auth/login", r.status === 200 && !!token, `status=${r.status}`);

  // 5. refresh (cookie)
  if (cookie) {
    const cookiePair = cookie.split(";")[0];
    r = await req("POST", "/auth/refresh", { headers: { Cookie: cookiePair } });
    check("POST /auth/refresh", r.status === 200 && !!r.data.Token, `status=${r.status} ${JSON.stringify(r.data).slice(0, 100)}`);
  } else {
    check("POST /auth/refresh", false, "no set-cookie from login");
  }

  // 6. fetch tests (POST like frontend)
  r = await req("POST", "/api/users/fetch-tests", { token, body: {} });
  const tests = (r.data && r.data.data) || [];
  check("POST /api/users/fetch-tests", r.status === 200 && Array.isArray(tests) && tests.length > 0, `count=${tests.length}`);

  // 7. fetch one test
  let test = null;
  if (tests.length) {
    r = await req("GET", `/api/users/fetch-tests/${tests[0].surveyId}`, { token });
    test = r.data && r.data.data && r.data.data[0];
    check("GET /api/users/fetch-tests/:id", r.status === 200 && !!test, `status=${r.status} surveyId=${tests[0].surveyId}`);
  }

  // 8. entry
  let attemptId = null;
  if (test && Array.isArray(test.questions) && test.questions.length) {
    const qs = test.questions.slice(0, Math.min(5, test.questions.length));
    const ans = qs.map((q) => {
      const opt = (q.options && q.options[0]) || { value: 1 };
      return { questionId: q.questionId, value: typeof opt.value === "number" ? opt.value : Number(opt.value) || 1 };
    });
    r = await req("POST", "/api/users/entry", {
      token,
      headers: { "x-username": username },
      body: { surveyId: test.surveyId, ans },
    });
    attemptId = r.data && r.data.Id;
    check("POST /api/users/entry", r.status === 201 && !!attemptId, `status=${r.status} id=${attemptId}`);
  }

  // 9. result (poll up to 20s)
  if (attemptId) {
    let ok = false, last = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      r = await req("GET", `/api/users/result/${username}/${attemptId}`, { token });
      last = r;
      if (r.status === 200) { ok = true; break; }
    }
    check("GET /api/users/result/:userId/:attemptId", ok, `status=${last && last.status}`);

    r = await req("GET", `/api/users/result/${username}`, { token });
    check("GET /api/users/result/:userId", r.status === 200, `status=${r.status}`);
  }

  // 10. forgot + reset + login with new password
  r = await req("POST", "/auth/forgot", { body: { username, dob } });
  const otp = r.data && r.data.OTP;
  check("POST /auth/forgot", r.status === 200 && !!otp, `status=${r.status}`);

  if (otp) {
    r = await req("POST", "/auth/reset", { body: { username, otp, newPassword } });
    check("POST /auth/reset", r.status === 200, `status=${r.status}`);
    r = await req("POST", "/auth/login", { body: { username, password: newPassword } });
    check("login with new password", r.status === 200 && !!r.data.Token, `status=${r.status}`);
  }

  // 11. admin new-test (valid minimal) then verify and clean up
  const surveyPayload = {
    name: `E2E Temp Test ${ts}`,
    description: "Temporary test created by e2e script",
    categories: [{ name: "Trait A" }],
    scoringMethod: "sum",
    totalQuestions: 1,
    duration: 5,
    level: "Beginner",
    recommended: false,
    questions: [{
      text: "I feel good",
      options: [{ value: 1, label: "No" }, { value: 5, label: "Yes" }],
      trait: "Trait A",
      reversedScore: false,
    }],
  };
  r = await req("POST", "/api/admin/new-test", { body: surveyPayload });
  const newSurveyId = r.data && r.data.surveyId;
  check("POST /api/admin/new-test", r.status === 201 && !!newSurveyId, `status=${r.status} ${JSON.stringify(r.data).slice(0, 140)}`);

  if (newSurveyId) {
    let ok = false;
    for (let i = 0; i < 10; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      r = await req("GET", `/api/users/fetch-tests/${newSurveyId}`, { token });
      if (r.status === 200) { ok = true; break; }
    }
    check("newly created test readable (index async)", ok, `status=${r.status}`);
  }

  // ---- cleanup DB ----
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const userDoc = await db.collection("users").findOne({ username });
  const userId = userDoc ? userDoc._id : null;

  const del = {};
  del.users = (await db.collection("users").deleteMany({ username })).deletedCount;
  del.refresh = (await db.collection("refreshtokens").deleteMany({ username })).deletedCount;
  del.responses = (await db.collection("surveyresponses").deleteMany({ username })).deletedCount;
  del.results = (await db.collection("results").deleteMany({ userId: username })).deletedCount;
  if (userId) del.loginlogs = (await db.collection("loginlogs").deleteMany({ userId })).deletedCount;
  if (newSurveyId) {
    del.tests = (await db.collection("tests").deleteMany({ surveyId: newSurveyId })).deletedCount;
    del.Tests = (await db.collection("Tests").deleteMany({ surveyId: newSurveyId })).deletedCount;
    del.questions = (await db.collection("questions").deleteMany({ surveyId: newSurveyId })).deletedCount;
    del.test_index = (await db.collection("test_index").deleteMany({ surveyId: newSurveyId })).deletedCount;
  }
  console.log("cleanup:", JSON.stringify(del));
  await mongoose.disconnect();

  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error("E2E crashed:", e); process.exit(2); });
