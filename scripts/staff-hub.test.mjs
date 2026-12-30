import { test } from "node:test";
import assert from "node:assert/strict";
import { workspacePermissions, staffAccessChanges, taskTransition, statuses } from "../app/operations/rules.mjs";
import { managesProject, canCreateTask, canStartProjectFor, taskFitsTeam, taskReviewer } from "../app/operations/projects.mjs";
import { workspaceTabs, readWorkspaceLocation } from "../app/operations/workspace-location.mjs";
import { noticeAudience, noticeScope } from "../app/operations/announcements.mjs";
import { employmentFields, monthlyTarget, teamSummary, groupLeaders, staffAction, staffRead } from "../app/operations/staff-hub.mjs";
import { closeTaskTimers, timerBlockReason } from "../app/operations/task-time.mjs";
import { deliveryUpdate, deliverySummary } from "../app/operations/kpis.mjs";

const today = "2026-12-30";
const user = { id: "a", access: workspacePermissions("employee", {}) };
const hr = { id: "hr", access: workspacePermissions("hr", {}) };
const task = { _id: "t", project: "p", assignees: ["a","b"], name: "Task", status: "In Progress", deadline: today };
const now = new Date("2026-12-30T11:00:00Z");
const forbidden = (error) => error.status === 403;

test("a teammate can complete their card without changing another person's card or issuing review decisions", () => {
  for (const status of statuses.filter((value) => !["Completed", "Changes Requested"].includes(value))) {
    assert.equal(taskTransition(status, "Completed", false, true), true);
    assert.equal(taskTransition(status, "Completed", false, false), false);
  }
  assert.equal(taskTransition("Completed", "In Progress", false, true), false);
  assert.equal(taskTransition("In Review", "Changes Requested", false, true), false);
  assert.equal(taskTransition("Changes Requested", "In Revision", false, true), true);
  const accepted = { ...task, ...deliveryUpdate(task, "Completed", today), status: "Completed" };
  assert.equal(timerBlockReason(accepted, user), "Task completed");
  assert.equal(deliverySummary([accepted], "b", "2026-12", today).percent, 100);
});

test("a shared card saves each running session under its own user, within the same transaction", async () => {
  const session = {}, rows = [];
  let timers = [5, 23, 1500].map((minutes,i) => ({ _id: String(i), startedAt: new Date(+now - minutes * 60000) }));
  const check = (filter, options) => {
    assert.deepEqual(filter, { task: "t", project: "p" });
    assert.equal(options.session, session);
  };
  const ops = { timers: {
    find(filter, options) { check(filter, options); return { toArray: async () => timers }; },
    async deleteMany(filter, options) { check(filter, options); timers = []; },
  }, time_entries: { async insertMany(entries, options) { assert.equal(options.session, session); rows.push(...entries); } } };
  const record = { createdBy: "reviewer", createdAt: now };
  await closeTaskTimers(ops, task, record, session);
  await closeTaskTimers(ops, task, record, session);
  assert.deepEqual(rows.map((e) => [e.user, e.duration, e.status]), [["0",5,"Tracked"],["1",23,"Tracked"],["2",1500,"Pending"]]);
  assert(rows.every((e) => e.autoStopped && +e.stoppedAt === +now));
  assert.equal(timers.length, 0);
});

test("project permission is additive, independent from HR, accounts and meal management", () => {
  for (const profile of [workspacePermissions("employee", { projectTools: true }), workspacePermissions("social-media-manager", {})]) {
    assert(profile.projects && profile.managedTeam);
    assert(!profile.people && !profile.accounts && !profile.payroll && !profile.teamReport);
    assert(workspaceTabs(profile).includes("Team"));
  }
  assert(!user.access.projects);
  assert.equal(readWorkspaceLocation("?page=team", user.access).tab, "Home");
  assert.equal(readWorkspaceLocation("?page=policies", user.access).tab, "Policies");
  assert.equal(readWorkspaceLocation("?page=team", hr.access).tab, "Team");
  assert(workspacePermissions("employee",{teamReport:true}).teamReport);
  assert(!workspacePermissions("employee",{designation:"CEO"}).teamReport);
});

test("empty or conflicting recipients never turn a private announcement into a broadcast", () => {
  assert.deepEqual(noticeAudience({ audience: "selected", recipients: ["a","a","b"] }), ["a","b"]);
  for (const recipients of [[],[null],["  "],["a",{}],null]) assert.equal(noticeAudience({ audience: "selected", recipients }), null);
  assert.equal(noticeAudience({ audience: "everyone", recipients:["b"] }), null);
  assert.deepEqual(noticeAudience({ audience: "everyone", recipients:[] }), []);
  assert.deepEqual(noticeScope(user), { $or: [{ audience: { $exists: false } }, { audience: "a" }] });
  assert.deepEqual(noticeScope({ id: "admin", access: { accounts:true } }).$or.at(-1), { createdBy: "admin" });
});

test("employment records validate dates and never accept role, account or bank updates", async () => {
  const fields = { birthDate:"1995-02-02", joined:"2020-01-01", joiningDesignation:"Intern", promotionDate:"2024-04-02" };
  assert.deepEqual(employmentFields({ ...fields, workspaceRole: "admin", projectTools: true, bank: {} }, today), fields);
  for (const change of [{birthDate:"2020-02-31"},{joined:"1990-01-01"},{promotionDate:"2019-01-01"},{promotionDate:"2030-01-01"}])
    assert.throws(() => employmentFields({ ...fields, ...change }, today));
  await assert.rejects(staffRead(user, {}, new URLSearchParams("staffRecord=b"), today), forbidden);
  await assert.rejects(staffRead(user, {}, new URLSearchParams("teamStatus"), today), forbidden);
  for (const action of ["savePolicy","kpiTarget","staffDetails","staffPdf"]) {
    await assert.rejects(staffAction(user, {}, { action, type:"joining" }, today, now), forbidden);
  }
});

test("a draft policy and its encrypted file are hidden until publication", async () => {
  const old = process.env.NEXTAUTH_SECRET;
  process.env.NEXTAUTH_SECRET = "staff-test-key";
  try {
    let row;
    const ops = { policies: {
      insertOne: async (data) => { row = data; },
      findOne: async (query) => query._id === row._id && (!query.published || row.published) ? row : null,
      updateOne: async (query, update) => {
        if (query.revision !== row.revision) return { matchedCount: 0 };
        Object.assign(row, update.$set); return { matchedCount: 1 };
      },
    } };
    const bytes = Buffer.from("%PDF-1.5\nsynthetic\n%%EOF");
    const policy = { action:"savePolicy", category:"Office hours", title:"Schedule", body:"Visit the office.", published:false };
    await assert.rejects(staffAction(hr, ops, { ...policy, pdf: "aGVsbG8=" }, today, now), /PDF/);
    await staffAction(hr, ops, { ...policy, pdf: bytes.toString("base64") }, today, now);
    assert(row.privatePdf);
    const download = () => staffAction(user, ops, { action:"staffPdf", type:"policy", id:row._id }, today, now);
    await assert.rejects(download(), { status: 404 });
    const publish = { ...policy, id:row._id, revision:row.revision, published:true };
    await staffAction(hr, ops, publish, today, now);
    await assert.rejects(staffAction(hr, ops, publish, today, now), { status:409 });
    assert.deepEqual(Buffer.from(await (await download()).arrayBuffer()),bytes);
  } finally { if(old === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = old; }
});

test("future targets are allowed, past periods and out of range goals are rejected", () => {
  const item = { month:"2027-01", count:20, quality:4.5, onTime:95, objective:"Complete campaign assets" };
  assert.deepEqual(monthlyTarget(item,today),item);
  for (const changes of [{month:"2026-11"},{count:0},{quality:6},{onTime:""},{onTime:101}])
    assert.throws(() => monthlyTarget({...item,...changes},today));
});

test("dashboard leaders weight tasks equally and do not reveal reviews, identities or notes", () => {
  const votes = (scores) => scores.map((score) => ({ score, comment:"Private" }));
  const result = groupLeaders([{author:"a",task:"one",reviews:votes([3,5])},{author:"a",task:"two",reviews:votes([5])},
    {author:"b",task:"three",reviews:votes([5])},{author:"c",task:"four",reviews:[]}], [{_id:"a",name:"A"},{_id:"c",name:"C"}]);
  assert.deepEqual(result,[{name:"A",rated:2,score:4.5}]);
});

test("status uses check-ins, approved leave and active tasks rather than counting completed cards", () => {
  const rows = teamSummary([{_id:"a"},{_id:"b"}], [{user:"a",checkIn:now}], [{user:"b"}],
    [{ ...task, status:"In Review", deadline:"2026-12-29" },{ ...task, status:"Completed" }],today);
  assert.deepEqual(rows.map((r) => [r.state,r.open,r.review,r.overdue]),[["Checked in",1,1,1],["On leave",1,1,1]]);
});

const sharedBoard = { _id: "brief", manager: "lead", members: ["a", "b"] };
const delegated = (level) => {
  const change = staffAccessChanges({ permission: "projectAccess", level });
  return { id: "a", access: workspacePermissions("employee", change) };
};

test("an administrator can grant, narrow and revoke creation independently of existing duties", () => {
  const person = { workspaceRole: "employee", mealManager: true, teamReport: true };
  for (const level of ["projects", "tasks", "assigned"]) {
    Object.assign(person, staffAccessChanges({ permission: "projectAccess", level, workspaceRole: "admin" }));
    const access = workspacePermissions(person.workspaceRole, person);
    assert.equal(access.projects, level === "projects");
    assert.equal(access.createTasks, level !== "assigned");
    assert.equal(access.managedTeam, level === "projects");
    assert(access.manageMeals && access.teamReport);
    assert(!access.people && !access.accounts && !access.finance && !access.payroll);
  }
  assert.deepEqual(staffAccessChanges({permission:"teamReport",enabled:true,projectTools:true}),{teamReport:true});
  assert.deepEqual(staffAccessChanges({permission:"projectTools",enabled:false}),{projectTools:false,taskTools:false});
  for (const input of [{permission:"workspaceRole",enabled:true},{permission:"taskTools",enabled:true},
    {permission:"projectAccess",level:"admin"},{permission:"projectTools",enabled:"true"}]) {
    assert.equal(staffAccessChanges(input), null);
  }
});

test("both delegation levels can add tasks only on their own teams, without manager controls", () => {
  for (const actor of [delegated("tasks"), delegated("projects"),
    { id: "a", access: workspacePermissions("employee", {projectTools:true}) },
    { id: "a", access: workspacePermissions("project-manager", {}) }]) {
    assert(canCreateTask(sharedBoard, actor));
    assert(!managesProject(sharedBoard, actor));
    assert(!taskReviewer({assignees:["b"]},sharedBoard,actor));
    assert(!canCreateTask({...sharedBoard,members:["b"]},actor));
    assert(!canCreateTask({...sharedBoard,deletedAt:new Date()},actor));
    assert(!canCreateTask(null,actor));
  }
  assert(taskFitsTeam({assignees:["a","b"]},sharedBoard));
  assert(!taskFitsTeam({assignees:["other"]},sharedBoard));
  assert(!canCreateTask(sharedBoard,user));
  assert(!canCreateTask(sharedBoard,delegated("assigned")));
  for (const actor of [{ ...user, id:"lead" },{ id:"admin",access:workspacePermissions("admin",{}) }]) {
    assert(canCreateTask(sharedBoard,actor) && managesProject(sharedBoard,actor));
  }
});

test("project grants reuse owned or assigned clients, not unrelated clients", async () => {
  const actor = delegated("projects");
  const client = { _id: "north", owner: "admin" };
  const shared = async (id) => id === client._id;
  const unexpected = () => assert.fail("unnecessary lookup");
  assert(await canStartProjectFor(client, actor, shared));
  assert(await canStartProjectFor({...client,owner:"a"}, actor, unexpected));
  assert(!await canStartProjectFor({...client,_id:"private"}, actor, shared));
  assert(!await canStartProjectFor(null,actor,unexpected));
  assert(!await canStartProjectFor(client, delegated("tasks"), unexpected));
  assert(!await canStartProjectFor(client, user, unexpected));
  assert(await canStartProjectFor(client, {id:"root",access:workspacePermissions("admin",{})}, unexpected));
});
