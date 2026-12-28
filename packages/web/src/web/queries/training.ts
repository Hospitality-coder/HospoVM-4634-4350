import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { useAction } from "../lib/mutate";

const keys = [orpc.training.key(), orpc.onboarding.key(), orpc.staff.key(), orpc.dashboard.key(), orpc.onboardingAdmin.key()];
export const useCourses = () => useQuery(orpc.training.courses.queryOptions());
export const useCourse = (id: number, fromOnboarding?: boolean) => useQuery(orpc.training.course.queryOptions({ input: { id, fromOnboarding } }));
export const useCompleteModule = () => useAction(orpc.training.completeModule.mutationOptions(), keys, false);
export const useSaveCourse = () => useAction(orpc.training.saveCourse.mutationOptions(), keys, "Course saved");
export const useSetCourseHidden = () => useAction(orpc.training.setHidden.mutationOptions(), [orpc.training.key()], false);
export const useDeleteCourse = () => useAction(orpc.training.deleteCourse.mutationOptions(), keys, "Course deleted");
export const useSaveModule = () => useAction(orpc.training.saveModule.mutationOptions(), keys, "Module saved");
export const useDeleteModule = () => useAction(orpc.training.deleteModule.mutationOptions(), keys, "Module deleted");
export const useAssignCourse = () => useAction(orpc.training.assign.mutationOptions(), keys, "Course assigned");
export const useMatrix = (venueId: number | null) => useQuery(orpc.training.matrix.queryOptions({ input: { venueId } }));
export const useCerts = (venueId: number | null) => useQuery(orpc.training.certs.queryOptions({ input: { venueId } }));
export const useSaveCert = () => useAction(orpc.training.saveCert.mutationOptions(), keys, "Certificate saved");
export const useDeleteCert = () => useAction(orpc.training.deleteCert.mutationOptions(), keys, "Certificate removed");
export const useSubmitMyCert = () => useAction(orpc.training.submitMine.mutationOptions(), keys, "Sent to your manager for verification");
