export const departments = ["Leadership", "Creative", "IT", "Content", "Social Media", "HR"];
export const designations = ["CEO", "Director", "Creative Director", "Graphics Designer", "IT Developer", "Video Editor", "Copywriter", "Intern", "Social Media Manager", "Strategist", "Office Operator", "HR"];

// Keep the original primary field for older accounts, reports and integrations.
export function staffDepartments(person) {
  return [...new Set([person?.department, ...(Array.isArray(person?.departments) ? person.departments : [])].filter(Boolean))];
}

export function staffTitles(person) {
  return [person?.designation, person?.additionalDesignation].filter(Boolean).join(" / ");
}

export function assignments(input, previous = {}) {
  const primary = input.department;
  const others = input.extraDepartments ?? [];
  const extra = input.additionalDesignation || "";
  const validTitle = (value) => typeof value === "string" && (designations.includes(value) || [previous.designation, previous.additionalDesignation].filter(Boolean).includes(value));
  if (!Array.isArray(others) || others.length > departments.length ||
      ![primary, ...others].every((d) => typeof d === "string" && (departments.includes(d) || staffDepartments(previous).includes(d))) ||
      !validTitle(input.designation) || (extra && (!validTitle(extra) || extra === input.designation))) return null;
  // Job titles never grant workspace permissions.
  return { department: primary, departments: [...new Set([primary, ...others])],
    designation: input.designation, additionalDesignation: extra };
}

export const reviewSections = ["username", "profile", "bank"];
export const sectionLabels = { profile: "Profile", bank: "Banking details", username: "Username" };
