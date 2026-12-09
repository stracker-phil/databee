import { useApiResult as useBurrowApiResult, type ApiResultOptions as BurrowApiResultOptions } from "@burrow/ui";
import { toAppError, type AppError } from "../api";

export type ApiResultOptions = Omit<BurrowApiResultOptions<AppError>, "toError">;

/** Burrow's `useApiResult` with DataBee's errors: whatever the fetcher rejects with arrives as an `AppError`. */
export function useApiResult<T>(key: string | null, fetcher: () => Promise<T>, options: ApiResultOptions = {}) {
  return useBurrowApiResult<T, AppError>(key, fetcher, { ...options, toError: toAppError });
}
