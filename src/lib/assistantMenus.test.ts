import { describe, expect, it } from "vitest";
import {
  ASSISTANT_MENUS,
  assistantMenuItems,
  MANAGEMENT_HOME,
  USER_HOME,
  resolveAssistantInput,
  type RouterState,
} from "./assistantMenus";
import { describePatrol, patrolHeadline, patrolStatusCounts } from "./assistantPatrolFormat";

const userState = (menu = USER_HOME): RouterState => ({ mode: "user", activeMenu: menu, activeSiteId: "site-1" });
const mgmtState = (menu = MANAGEMENT_HOME): RouterState => ({ mode: "management", activeMenu: menu, activeSiteId: "site-1" });
const manager = { canManage: true };
const guard = { canManage: false };

describe("context-aware numeric menu routing", () => {
  it("management home 1 opens Organization Setup", () => {
    const result = resolveAssistantInput(mgmtState(), "1", manager);
    expect(result).toMatchObject({ kind: "menu", menuKey: "management_organization" });
    expect(result.state.activeMenu).toBe("management_organization");
  });

  it("management home 2 opens Devices after Operations was removed", () => {
    expect(resolveAssistantInput(mgmtState(), "2", manager)).toMatchObject({ kind: "menu", menuKey: "management_devices" });
  });

  it("opens Bulk Registration without renumbering existing management items", () => {
    expect(resolveAssistantInput(mgmtState(), "12", manager)).toMatchObject({ kind: "action", action: "bulk_registration" });
  });

  it("operations 2 opens the Patrol Status submenu", () => {
    expect(resolveAssistantInput(mgmtState("management_operations"), "2", manager)).toMatchObject({
      kind: "menu",
      menuKey: "management_patrol_status",
    });
  });

  it("operations 3 returns Missed Checkpoints", () => {
    expect(resolveAssistantInput(mgmtState("management_operations"), "3", manager)).toMatchObject({
      kind: "action",
      action: "missed_checkpoints",
    });
  });

  it("user home shows report actions only", () => {
    expect(resolveAssistantInput(userState(), "1", guard)).toMatchObject({ kind: "action", action: "report:checkpoint_scan" });
    expect(resolveAssistantInput(userState(), "2", guard)).toMatchObject({ kind: "action", action: "report:device_scan" });
    expect(resolveAssistantInput(userState(), "3", guard)).toMatchObject({ kind: "action", action: "report:patrol" });
    expect(resolveAssistantInput(userState(), "4", guard)).toMatchObject({ kind: "action", action: "report:sos" });
    expect(resolveAssistantInput(userState(), "5", guard)).toMatchObject({ kind: "action", action: "report:incident" });
    expect(resolveAssistantInput(userState(), "6", guard)).toMatchObject({ kind: "action", action: "report:datalog" });
    expect(resolveAssistantInput(userState(), "7", guard)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
  });

  it("user home has no operational numeric shortcuts", () => {
    expect(resolveAssistantInput(userState(), "8", guard)).toMatchObject({ kind: "unknown" });
  });

  it("attendance management routes biometric management as option 2", () => {
    const attendanceMenu = ASSISTANT_MENUS.management_attendance.items.map((item) => item.label);
    expect(attendanceMenu).toEqual([
      "Attendance Overview",
      "Biometric Management",
      "Biometric Test Evaluation",
      "Live Attendance Events",
      "Attendance Reviews",
      "Shift Management",
      "Attendance Reports",
      "Back",
    ]);
    expect(resolveAssistantInput(mgmtState("management_attendance"), "2", manager)).toMatchObject({ kind: "action", action: "attendance_biometric_management" });
    expect(resolveAssistantInput(mgmtState("management_attendance"), "8", manager)).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
  });

  it("numeric meaning changes after submenu navigation", () => {
    const opened = resolveAssistantInput(mgmtState(), "2", manager);
    const before = resolveAssistantInput(mgmtState(), "2", manager);
    const after = resolveAssistantInput(opened.state, "2", manager);
    expect(before).toMatchObject({ kind: "menu", menuKey: "management_devices" });
    expect(after).toMatchObject({ kind: "action", action: "devices_offline" });
  });

  it("back returns to the parent menu", () => {
    const result = resolveAssistantInput(mgmtState("management_operations"), "back", manager);
    expect(result).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
  });

  it("uses navigation history for repeated back commands", () => {
    const attendance = resolveAssistantInput(mgmtState(), "11", manager);
    expect(attendance).toMatchObject({ kind: "menu", menuKey: "management_attendance" });
    expect(attendance.state.history).toEqual([MANAGEMENT_HOME]);

    const backToManagement = resolveAssistantInput(attendance.state, "BACK", manager);
    expect(backToManagement).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
    expect(backToManagement.state.history).toEqual([]);
  });

  it("does not treat longer messages containing back as navigation", () => {
    const result = resolveAssistantInput(mgmtState("management_attendance"), "go back later", manager);
    expect(result.kind).not.toBe("menu");
    expect(result.state.activeMenu).toBe("management_attendance");
  });

  it("menu returns to the current mode home", () => {
    expect(resolveAssistantInput(mgmtState("management_reports"), "menu", manager)).toMatchObject({ menuKey: MANAGEMENT_HOME });
    expect(resolveAssistantInput(userState("user_reports"), "menu", guard)).toMatchObject({ menuKey: USER_HOME });
  });

  it("cancel resets to mode home", () => {
    expect(resolveAssistantInput(userState("user_reports"), "cancel", guard)).toMatchObject({ menuKey: USER_HOME });
  });
});

describe("Patrol Status replaces the separate patrol outcome items", () => {
  it("keeps patrol status out of User Mode and only in management operations", () => {
    const removed = ["completed_patrols", "incomplete_patrols", "late_patrols", "missed_patrols", "menu:patrol_status"];
    const userActions = ASSISTANT_MENUS[USER_HOME].items.map((item) => item.action);
    for (const action of removed) expect(userActions).not.toContain(action);
    const managementActions = ASSISTANT_MENUS["management_operations"].items.map((item) => item.action);
    expect(managementActions).toContain("menu:patrol_status");
  });

  it("keeps management Patrol Status drill-downs working", () => {
    const state = mgmtState("management_patrol_status");
    expect(resolveAssistantInput(state, "1", manager)).toMatchObject({ action: "completed_patrols" });
    expect(resolveAssistantInput(state, "2", manager)).toMatchObject({ action: "incomplete_patrols" });
    expect(resolveAssistantInput(state, "3", manager)).toMatchObject({ action: "late_patrols" });
    expect(resolveAssistantInput(state, "4", manager)).toMatchObject({ action: "missed_patrols" });
  });

  it("back from Patrol Status returns to the correct parent menu", () => {
    expect(resolveAssistantInput(userState("user_patrol_status"), "5", guard)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
    expect(resolveAssistantInput(mgmtState("management_patrol_status"), "5", manager)).toMatchObject({
      kind: "menu",
      menuKey: "management_home",
    });
  });

  it("routes User Mode operational language to Dashboard guidance and Management Mode to management screens", () => {
    expect(resolveAssistantInput(userState(), "patrol status", guard)).toMatchObject({ kind: "action", action: "dashboard_guidance" });
    expect(resolveAssistantInput(mgmtState("management_devices"), "show patrol status", manager)).toMatchObject({
      menuKey: "management_patrol_status",
    });
  });

  it("counts each outcome from the active-site session rows only", () => {
    const rows = [
      { status: "completed", site_id: "site-1" },
      { status: "completed_late", site_id: "site-1" },
      { status: "incomplete", site_id: "site-1" },
      { status: "late_start", site_id: "site-1" },
      { status: "missed", site_id: "site-1" },
      { status: "missed", site_id: "site-2" },
    ];
    const scoped = rows.filter((row) => row.site_id === "site-1");
    expect(patrolStatusCounts(scoped)).toEqual({ completed: 2, incomplete: 1, late: 2, missed: 1 });
    expect(patrolStatusCounts(rows.filter((row) => row.site_id === "site-2"))).toEqual({
      completed: 0,
      incomplete: 0,
      late: 0,
      missed: 1,
    });
  });
});

describe("permission-checked mode switching", () => {
  it("keeps User Mode numeric options report-only for authorized and unauthorized users", () => {
    expect(resolveAssistantInput(userState(), "7", manager)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
    expect(resolveAssistantInput(userState(), "7", guard)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
  });


  it("allows management switching by explicit text for authorized users only", () => {
    expect(resolveAssistantInput(userState(), "management", manager)).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
    expect(resolveAssistantInput(userState(), "management", guard)).toMatchObject({ kind: "denied" });
  });

  it("blocks management actions typed directly by unauthorized users", () => {
    expect(resolveAssistantInput(userState(), "lock device MX-021", guard)).toMatchObject({ kind: "denied" });
    expect(resolveAssistantInput(userState(), "generate report", guard)).toMatchObject({ kind: "denied" });
  });


  it("routes Organization Setup actions from the submenu", () => {
    expect(resolveAssistantInput(mgmtState("management_organization"), "1", { ...manager, isPlatformOwner: true })).toMatchObject({ action: "register_company" });
    expect(resolveAssistantInput(mgmtState("management_organization"), "2", { ...manager, isPlatformOwner: true })).toMatchObject({ action: "register_site" });
    expect(resolveAssistantInput(mgmtState("management_organization"), "3", { ...manager, isPlatformOwner: true })).toMatchObject({ action: "view_companies" });
    expect(resolveAssistantInput(mgmtState("management_organization"), "4", { ...manager, isPlatformOwner: true })).toMatchObject({ action: "view_sites" });
    expect(resolveAssistantInput(mgmtState("management_organization"), "1", manager)).toMatchObject({ action: "register_site" });
    expect(resolveAssistantInput(mgmtState("management_organization"), "register company", manager)).toMatchObject({ kind: "denied" });
  });
  it("opens WhatsApp management from management home", () => {
    const result = resolveAssistantInput(mgmtState(), "7", manager);
    expect(result).toMatchObject({ kind: "menu", menuKey: "management_whatsapp" });
  });

  it("returns to the user assistant from management", () => {
    const result = resolveAssistantInput(mgmtState(), "10", manager);
    expect(result.state.mode).toBe("user");
    expect(result.state.activeMenu).toBe(USER_HOME);
  });
});

describe("natural language stays independent of numeric routing", () => {
  it("routes report language for both modes", () => {
    expect(resolveAssistantInput(userState(), "show yesterday's report", guard)).toMatchObject({ action: "report:yesterday" });
    expect(resolveAssistantInput(userState(), "show reports", guard)).toMatchObject({ kind: "menu", menuKey: "user_reports" });
    expect(resolveAssistantInput(mgmtState(), "show reports", manager)).toMatchObject({ kind: "menu", menuKey: "management_reports" });
    expect(resolveAssistantInput(mgmtState(), "generate patrol report", manager)).toMatchObject({ action: "generate_report" });
  });

  it("routes management operational language normally but redirects User Mode operations to Dashboard guidance", () => {
    expect(resolveAssistantInput(mgmtState("management_devices"), "which checkpoints were missed?", manager)).toMatchObject({ action: "missed_checkpoints" });
    expect(resolveAssistantInput(userState("user_reports"), "show missed patrols", guard)).toMatchObject({ action: "dashboard_guidance" });
    expect(resolveAssistantInput(userState(), "show completed patrols", guard)).toMatchObject({ action: "dashboard_guidance" });
    expect(resolveAssistantInput(userState(), "late patrols", guard)).toMatchObject({ action: "dashboard_guidance" });
    expect(resolveAssistantInput(userState(), "incomplete patrols", guard)).toMatchObject({ action: "dashboard_guidance" });
    expect(resolveAssistantInput(userState(), "which devices are offline", guard)).toMatchObject({ action: "dashboard_guidance" });
  });

  it("keeps the active site across navigation", () => {
    const opened = resolveAssistantInput(mgmtState(), "2", manager);
    expect(opened.state.activeSiteId).toBe("site-1");
    expect(resolveAssistantInput(opened.state, "2", manager).state.activeSiteId).toBe("site-1");
  });
});

describe("patrol output includes canonical times", () => {
  const missed = {
    id: "s1",
    status: "missed",
    scheduled_start: "2026-08-24T04:00:00.000Z",
    scheduled_end: "2026-08-24T05:00:00.000Z",
    actual_start: null,
    checkpoint_completed: 0,
    checkpoint_total: 5,
    site_id: "site-1",
    patrol_name: "Night Patrol",
    site_name: "Airport Junction",
  };

  it("shows scheduled time, site and date for missed patrols", () => {
    const view = describePatrol(missed);
    expect(view.scheduledTime).toBe("06:00");
    expect(view.scheduledWindow).toBe("06:00 - 07:00");
    expect(view.site).toBe("Airport Junction");
    expect(view.date).toContain("2026");
    expect(view.status).toBe("missed");
    expect(patrolHeadline(missed)).toBe("06:00 - Missed - Night Patrol");
  });

  it("shows scheduled, actual and late-by for late patrols", () => {
    const view = describePatrol({ ...missed, status: "late_start", actual_start: "2026-08-24T04:25:00.000Z" });
    expect(view.scheduledTime).toBe("06:00");
    expect(view.actualStart).toBe("06:25");
    expect(view.lateBy).toBe("25 min");
  });

  it("shows completed vs expected checkpoints for incomplete patrols", () => {
    const view = describePatrol({ ...missed, status: "incomplete", checkpoint_completed: 3 });
    expect(view.checkpoints).toBe("3/5");
    expect(view.missedCheckpoints).toBe(2);
  });

  it("never invents times when the backend has none", () => {
    const view = describePatrol({ ...missed, scheduled_start: null, scheduled_end: null });
    expect(view.scheduledTime).toBe("Unknown");
    expect(view.scheduledWindow).toBeNull();
    expect(view.actualStart).toBeNull();
  });
});

describe("Reports category menu", () => {
  it("shows the six simplified PDF report actions", () => {
    expect(resolveAssistantInput(userState(), "1", guard)).toMatchObject({ kind: "action", action: "report:checkpoint_scan" });
    expect(resolveAssistantInput(userState("user_reports"), "1", guard)).toMatchObject({ kind: "action", action: "report:checkpoint_scan" });
    expect(resolveAssistantInput(userState("user_reports"), "2", guard)).toMatchObject({ kind: "action", action: "report:device_scan" });
    expect(resolveAssistantInput(userState("user_reports"), "3", guard)).toMatchObject({ kind: "action", action: "report:patrol" });
    expect(resolveAssistantInput(userState("user_reports"), "4", guard)).toMatchObject({ kind: "action", action: "report:sos" });
    expect(resolveAssistantInput(userState("user_reports"), "5", guard)).toMatchObject({ kind: "action", action: "report:incident" });
    expect(resolveAssistantInput(userState("user_reports"), "6", guard)).toMatchObject({ kind: "action", action: "report:datalog" });
    expect(resolveAssistantInput(userState("user_reports"), "7", guard)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
  });


  it("keeps Scan Investigations out of User Mode but available in Management Reports", () => {
    expect(ASSISTANT_MENUS.user_reports.items.map((item) => item.label)).not.toContain("Scan Investigations");
    expect(ASSISTANT_MENUS.management_reports.items.map((item) => item.label)).toContain("Scan Investigations");
    expect(resolveAssistantInput(userState("user_reports"), "scan investigations", guard)).toMatchObject({ kind: "denied" });
    expect(resolveAssistantInput(userState("user_reports"), "7", guard)).toMatchObject({ kind: "menu", menuKey: USER_HOME });
    expect(resolveAssistantInput(mgmtState("management_reports"), "7", { ...manager, isPlatformOwner: true })).toMatchObject({ kind: "action", action: "report:scan_investigations" });
    expect(resolveAssistantInput(mgmtState("management_reports"), "8", { ...manager, isPlatformOwner: true })).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
    expect(resolveAssistantInput(mgmtState("management_reports"), "scan investigations", manager)).toMatchObject({ kind: "action", action: "report:scan_investigations" });
  });


  it("does not expose retired Device Security Reports through the simplified menu", () => {
    expect(resolveAssistantInput(mgmtState(), "device security reports", manager)).toMatchObject({ kind: "unknown" });
    expect(resolveAssistantInput(mgmtState(), "device security reports", { canManage: true, isPlatformOwner: true })).toMatchObject({ kind: "unknown" });
  });
});


describe("MonitorMax demo management permissions", () => {
  const owner = { canManage: true, isPlatformOwner: true, canManageDemo: true };
  it("adds demo management only for an owner viewing MonitorMax and keeps numeric options aligned", () => {
    expect(resolveAssistantInput(mgmtState("management_checkpoints"), "2", owner)).toMatchObject({ kind: "menu", menuKey: "management_demo_checkpoints" });
    expect(resolveAssistantInput(mgmtState("management_checkpoints"), "2", manager)).toMatchObject({ kind: "action", action: "missed_checkpoints" });
    expect(resolveAssistantInput(mgmtState("management_checkpoints"), "2", { ...owner, canManageDemo: false })).toMatchObject({ kind: "action", action: "missed_checkpoints" });
  });
  it("routes bulk, individual and history actions and returns to Checkpoints", () => {
    const state = mgmtState("management_demo_checkpoints");
    expect(resolveAssistantInput(state, "1", owner)).toMatchObject({ kind: "action", action: "demo_relocate_all" });
    expect(resolveAssistantInput(state, "2", owner)).toMatchObject({ kind: "action", action: "demo_relocate_individual" });
    expect(resolveAssistantInput(state, "3", owner)).toMatchObject({ kind: "action", action: "demo_location_history" });
    expect(resolveAssistantInput(state, "4", owner)).toMatchObject({ kind: "menu", menuKey: "management_checkpoints" });
  });
  it("denies typed demo actions outside owner MonitorMax management context", () => {
    for (const text of ["Demo Checkpoint Management", "Relocate all demo checkpoints", "Update individual checkpoint location", "View previous locations"]) {
      expect(resolveAssistantInput(mgmtState(), text, manager)).toMatchObject({ kind: "denied" });
      expect(resolveAssistantInput(mgmtState(), text, { ...owner, canManageDemo: false })).toMatchObject({ kind: "denied" });
      expect(resolveAssistantInput(userState(), text, owner)).toMatchObject({ kind: "denied" });
    }
  });
});


it("refreshes retained checkpoint menu numbering when demo eligibility changes", () => {
  const checkpointMenu = "management_checkpoints";
  expect(assistantMenuItems(checkpointMenu, true, true)[1]).toEqual({ label: "Demo Checkpoint Management", action: "menu:management_demo_checkpoints" });
  const afterSwitch = assistantMenuItems(checkpointMenu, true, false);
  expect(afterSwitch[1]).toEqual({ label: "Missed Checkpoints", action: "missed_checkpoints" });
  afterSwitch.forEach((item, index) => {
    const result = resolveAssistantInput(mgmtState(checkpointMenu), String(index + 1), { canManage: true, isPlatformOwner: true, canManageDemo: false });
    if (item.action === "back") expect(result).toMatchObject({ kind: "menu", menuKey: MANAGEMENT_HOME });
    else expect(result).toMatchObject({ kind: "action", action: item.action });
  });
});

describe("checkpoint editing in the management assistant", () => {
  const state = (mode: "user" | "management") => ({ mode, activeMenu: "management_checkpoints", activeSiteId: null });
  it("offers Edit Checkpoint to managers after the existing options, without renumbering them", () => {
    const labels = assistantMenuItems("management_checkpoints", false, false).map((item) => item.label);
    expect(labels).toEqual(["View Checkpoints", "Missed Checkpoints", "Pending Unregistered Checkpoints", "Register Checkpoint", "Edit Checkpoint", "Back"]);
    expect(resolveAssistantInput(state("management"), "5", { canManage: true })).toMatchObject({ kind: "action", action: "edit_checkpoint" });
    expect(resolveAssistantInput(state("management"), "deactivate checkpoint", { canManage: true })).toMatchObject({ kind: "action", action: "edit_checkpoint" });
  });
  it("denies checkpoint editing to guards and outside management mode", () => {
    expect(resolveAssistantInput(state("management"), "edit checkpoint", { canManage: false })).toMatchObject({ kind: "denied" });
    expect(resolveAssistantInput(state("user"), "edit checkpoint", { canManage: true })).toMatchObject({ kind: "denied" });
  });
});
