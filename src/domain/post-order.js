// The main editor keeps its own fields. Its position can change independently.
export function getOrderedPosts(state) {
  const posts = (state.replyParents || [])
    .map((item, target) => ({ item, target }))
    .reverse();
  const position = Number.isInteger(state.mainPostPosition)
    ? Math.max(0, Math.min(state.mainPostPosition, posts.length))
    : posts.length;
  posts.splice(position, 0, { item: state, target: "main" });
  return posts;
}

export function setPostOrder(state, posts) {
  state.mainPostPosition = posts.findIndex(({ target }) => target === "main");
  state.replyParents = posts
    .filter(({ target }) => target !== "main")
    .map(({ item }) => item)
    .reverse();
}

export function movePost(state, target, direction) {
  const posts = getOrderedPosts(state);
  const from = posts.findIndex((entry) => entry.target === target);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= posts.length) {
    return null;
  }
  const [entry] = posts.splice(from, 1);
  posts.splice(to, 0, entry);
  setPostOrder(state, posts);
  return entry.target === "main"
    ? "main"
    : state.replyParents.indexOf(entry.item);
}
