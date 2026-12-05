# Queues and Deques

A queue is a line at a coffee shop. The first person in line is served first. That is **FIFO**: first in, first out.

```mermaid
flowchart LR
    A["a<br/>front"] --> B["b"] --> C["c"] --> D["d<br/>back"]
    D -.->|"enqueue e"| E["e"]
    A -.->|"dequeue"| Out["a leaves<br/>front becomes b"]
```

Enqueue at the back and dequeue from the front. Both are `O(1)` in a proper queue.

Queues are the data structure of fairness and order. When you want to process things in the order they arrived, or visit a graph in rings of distance, a queue gives you that behavior without extra sorting.

## The 20% you need

- A queue adds at the back and removes from the front: FIFO.
- BFS uses a queue to visit nodes in order of distance.
- Mark nodes visited when you enqueue them, not when you dequeue them, to avoid duplicate work.
- Capture the queue size before a level to process a tree one level at a time.
- A deque supports both ends and powers the monotonic window maximum.
- A queue is not a stack with a different name; the ends used for insertion and removal are the whole point.

## Queues make BFS fair

Breadth-first search visits a graph in rings of distance:

```mermaid
flowchart TD
    subgraph L0["level 0"]
        A["A"]
    end
    subgraph L1["level 1"]
        B["B"]
        C["C"]
    end
    subgraph L2["level 2"]
        D["D"]
        E["E"]
        F["F"]
    end
    A --> B
    A --> C
    B --> D
    B --> E
    C --> F
```

A queue processes `A`, then `B` and `C`, then `D`, `E`, and `F`. A stack would dive down one branch first, which is DFS instead.

```text
queue = [start]
visited = {start}

while queue is not empty:
    node = dequeue()
    for neighbor in node.neighbors:
        if neighbor not in visited:
            visited.add(neighbor)
            enqueue(neighbor)
```

Mark a node as visited when you enqueue it, not when you dequeue it. Otherwise several nodes can enqueue the same neighbor before it is processed.

## Level-by-level processing

To process one tree level at a time, capture the queue size before the inner loop:

```text
while queue:
    level_size = len(queue)
    level = []
    repeat level_size times:
        node = dequeue()
        level.append(node)
        enqueue node's children
    record level
```

**Level Lines** and **Right View** use exactly this pattern. The captured size is the boundary between the current level and the next one.

## Deques: both ends are open

A deque (pronounced "deck") is a double-ended queue. You can push and pop at either end.

```text
push_front(1)   1
push_back(3)    1 3
push_front(0)   0 1 3
pop_back()      0 1
pop_front()     1
```

This is useful when some items expire from the front while newer items are still arriving at the back. A monotonic deque is the classic example: indices stay in order, values stay decreasing, and stale indices leave from the front.

```text
window max candidates for k = 3

value 1 -> [1]
value 3 -> [3]        (1 is smaller and older)
value -1 -> [3, -1]
value -3 -> [3, -1, -3]
value 5 -> [5]        (everything smaller leaves the back)
```

When the window moves, remove the front if its index is no longer inside the window. The front is always the maximum. **Window Max** is the full exercise.

## Circular buffers

In a fixed-size queue, you can reuse memory with two indices that wrap around. This is how many network and audio buffers work: a write index adds, a read index removes, and the indices wrap modulo the buffer size.

You rarely need to implement one in an interview, but recognizing the idea helps when a problem mentions a fixed-capacity stream.

## Queues in system design

Queues are not only for graph traversal. A message queue between services smooths bursts, retries failed work, and decouples producers from consumers. The same FIFO idea becomes a reliability tool. You will see it again in the system design lessons.

## Algorithms to learn with queues and deques

- **Breadth-first search** — Visit a graph in distance order and find shortest paths when every edge has the same cost. This is the main use of a queue in coding interviews.
- **Level-order tree traversal** — Process one depth at a time by capturing the queue size. Practice with **Level Lines** and **Right View**.
- **Multi-source BFS** — Put every starting point in the queue at once. This computes distance to the nearest source, as in **Orange Rot** and **Nearest Zero**.
- **Topological sort with Kahn's algorithm** — Repeatedly take nodes with no remaining prerequisites; the queue holds the ready nodes. This appears in the graph-algorithms lesson.
- **Sliding-window maximum** — A monotonic deque keeps the largest candidate at the front while stale indices leave from the back. Practice with **Window Max**.
- **Task scheduling and rate limiting** — A queue or deque can model work waiting for a worker or requests waiting for a time slot.

If the problem says "process in arrival order," "shortest number of steps," or "one level at a time," a queue should be one of your first guesses.
