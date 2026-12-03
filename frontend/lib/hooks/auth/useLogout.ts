import {matchQuery, useMutation, useQueryClient} from '@tanstack/react-query';
import {getMe, logout} from '@/lib/api/authApi';
import {clearSocialCache} from '@/lib/kali/store/storage';
import {meQueryKey} from './useMeQuery';

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      const me = queryClient.getQueryData<Awaited<ReturnType<typeof getMe>>>(meQueryKey);
      clearSocialCache(me?.user.id);
      // Profile and other per-user queries are not keyed by user and would otherwise show
      // the last account's data to the next one in this tab. "me" is reset, not removed,
      // so the auth gate sees the sign-out and redirects.
      queryClient.removeQueries({predicate: query => !matchQuery({queryKey: meQueryKey}, query)});
      await queryClient.invalidateQueries({queryKey: meQueryKey});
      await queryClient.resetQueries({queryKey: meQueryKey});
    }
  });
}