# Recursion and Backtracking

Recursion is a function that calls itself on a smaller version of the same problem. Backtracking is recursion that tries a choice, explores it, and then undoes it.

The mental shift is to stop tracing every call in your head and instead ask: **if the smaller problem were already solved, how would I solve this one?** That question is the heart of every recursive solution. Backtracking adds a second question: **how do I clean up after trying a choice?**

## The 20% you need

- Every recursive function needs a base case and a recursive case that makes progress.
- The call stack stores the waiting calls; recursion uses `O(depth)` extra space.
- Backtracking is choose, explore, then unchoose.
- Copy a mutable path before saving it, or every answer will point to the same list.
- Pruning cuts branches that cannot possibly succeed.
- If the problem naturally splits into smaller copies, recursion is usually the clearest tool.

## The two required parts

Every recursive function needs:

1. **A base case** that returns without recursing.
2. **A recursive case** that makes the problem smaller.

```text
countdown(n):
    if n == 0:          # base case
        return
    print(n)
    countdown(n - 1)    # smaller problem
```

If the input does not get smaller, the calls never stop and the stack runs out of room.

The base case is not just a stopping condition. It is the smallest version of the problem whose answer you already know. If you cannot state that answer, the recursion is not ready.

## The call stack

Each call waits for the next one to finish.

```mermaid
flowchart TD
    C3["countdown(3)"] -->|call| C2["countdown(2)"]
    C2 -->|call| C1["countdown(1)"]
    C1 -->|call| C0["countdown(0)"]
    C0 -.->|return| C1
    C1 -.->|return| C2
    C2 -.->|return| C3
```

The maximum number of waiting calls is the depth. That is why a recursive solution has `O(depth)` space even if it creates no arrays.

## Choose, explore, unchoose

Backtracking explores a decision tree. At each node, you make a choice, recurse, and then undo the choice.

Subsets of `[1, 2]`:

```mermaid
flowchart TD
    S["start: []"] --> I1["include 1 → [1]"]
    S --> E1["exclude 1 → []"]
    I1 --> I2["include 2 → [1, 2] (record)"]
    I1 --> E2["exclude 2 → [1] (record)"]
    E1 --> I3["include 2 → [2] (record)"]
    E1 --> E3["exclude 2 → [] (record)"]
```

The shape:

```text
path.append(choice)
explore(next position)
path.pop()
```

If you forget `pop`, the path leaks into sibling branches. If you store `path` directly in the result list, every recorded answer points at the same mutable list. Store a **copy**.

## Permutations

For permutations, order matters, so you need to know which values are already used.

```mermaid
flowchart TD
    R["[1, 2, 3]"] --> C1["choose 1"]
    R --> C2["choose 2 → ..."]
    C1 --> C12["choose 2"]
    C1 --> C13["choose 3"]
    C12 --> P123["1, 2, 3"]
    C13 --> P132["1, 3, 2"]
```

Use a `used` array or swap values in place. Swapping avoids an extra array but makes the undo step explicit.

## Pruning

Backtracking can be enormous. Pruning removes branches early.

**Sum Combinations** asks for combinations that add to a target. Once the running sum exceeds the target, stop exploring that branch. If the candidates are sorted, you can also stop when the next candidate is too large.

```text
candidates: [2, 3, 5], target: 8

[2, 2, 2, 2] = 8  -> keep
[2, 2, 3] = 7     -> continue
[2, 2, 5] = 9     -> too large, stop
```

No matter what comes after `5`, adding more positive values cannot bring the sum back down. The branch is dead.

## Recursion is a tool, not a requirement

Any recursion can be rewritten with an explicit stack. Sometimes that is clearer; sometimes it is worse. Use recursion when the problem naturally splits into smaller copies, and use an explicit stack when you need to pause, resume, or limit depth.

In an interview, say what each recursive call represents. "This call returns the number of ways to climb the remaining stairs" is much clearer than "this function recurses on i + 1."

## Data structures to know first

- **Stacks** — The call stack is a stack. Understanding push/pop makes recursion's space cost and backtracking's undo step much easier to see.
- **Arrays and Strings** — Most backtracking paths are built from array or string choices, and you need to copy or undo those choices correctly.
- **Hash Maps and Sets** — Use them for `used` sets, frequency counts, and memoization of repeated states.
- **Trees** — A tree is a recursive structure. Once recursion feels natural, tree traversals become a direct application of the same idea.
- **Graphs** — DFS is recursion over neighbors, and backtracking on a graph needs a visited set to avoid loops.

If you can write a base case and a smaller recursive call, you are ready. The rest is practice in choosing what to undo.
