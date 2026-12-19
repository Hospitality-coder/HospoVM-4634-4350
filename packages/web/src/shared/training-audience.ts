export const isManagementCourse = (audience: string) => audience.trim().toLowerCase() === "management";
export const canSeeCourseAudience = (role: string, audience: string) =>
  !isManagementCourse(audience) || role === "manager" || role === "admin";
