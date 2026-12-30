// Follow asynchronously rendered messages until the reader scrolls away.
export function watchChatScroll(thread: HTMLElement) {
  let following = true;
  let savedTop: number | undefined;
  let pinned = 0;
  const atBottom = () => thread.scrollHeight - thread.clientHeight - thread.scrollTop <= 24;
  // New text and the keyboard also leave the end out of sight for a moment: only moving up from it is the reader's doing.
  const scroll = () => { if (!document.hidden && savedTop === undefined && !(following && thread.scrollTop >= pinned)) following = atBottom(); };
  const bottom = () => {
    // Before the first message there is a greeting, which is read from the top.
    if (following && !thread.querySelector('.provider-empty') && !document.hidden && savedTop === undefined) { thread.scrollTop = thread.scrollHeight; pinned = thread.scrollTop; }
  };
  const visibility = () => {
    if (document.hidden) savedTop ??= thread.scrollTop;
    else if (savedTop !== undefined) {
      thread.scrollTop = savedTop;
      savedTop = undefined;
      following = atBottom();
    }
  };
  bottom();
  const observer = new ResizeObserver(bottom);
  const content = thread.querySelector('.ai-thread-content');
  if (content) observer.observe(content);
  observer.observe(thread);
  thread.addEventListener('scroll', scroll);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    observer.disconnect();
    thread.removeEventListener('scroll', scroll);
    document.removeEventListener('visibilitychange', visibility);
  };
}
