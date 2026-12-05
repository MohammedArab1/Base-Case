# Hash Maps and Sets

A hash map is like a wall of labelled drawers.

```mermaid
flowchart LR
    KA["key apple"] --> DA["drawer 42"] --> VA["value 3"]
    KB["key banana"] --> DB["drawer 17"] --> VB["value 1"]
    KC["key cherry"] --> DC["drawer 09"] --> VC["value 7"]
```

You do not open every drawer. You compute a label from the key, go to that drawer, and take what you need. That is the everyday idea behind a hash function.

The reason this matters in interviews is simple: a hash map turns a lot of "search through everything I have seen" work into "check this one key." That change is often the difference between an `O(n²)` solution and an `O(n)` one.

## The 20% you need

- A hash map stores key-value pairs and usually gives average `O(1)` lookup, insert, and delete.
- A hash set is a hash map that only remembers keys; use it for membership questions.
- The worst case is `O(n)` when many keys collide, but a good hash function makes that rare.
- Store the smallest useful value: a boolean for "seen", an index for "where", a count for "how many."
- Check before insert when the current item must not pair with itself.
- The usual interview move is to remember something on the first pass so you never need to scan backwards.

## From list search to instant recall

Suppose you want to know whether a value appeared earlier in a list. With a list, you might scan backwards:

```text
[2, 7, 11, 15]
       ↑
"have I seen 2 before?"  -> look through everything on the left
```

With a set, you remember what you saw:

```text
seen = {}

2  -> not in seen -> add 2
7  -> not in seen -> add 7
11 -> not in seen -> add 11
```

The set answers "have I seen this?" without rescanning. Each check is average `O(1)`, so one pass over the input is `O(n)`.

This is the core move behind duplicate detection, "contains a value" questions, and the visited set in a graph traversal. The structure does not make the problem clever by itself. It removes the repeated search.

## Keys and values

A map adds a value to each key. The value can be a count, an index, a list, or anything else that helps you answer the question.

```text
word frequencies

"the"    -> 3
"quick"  -> 1
"brown"  -> 1
```

The code shape is usually:

```text
for item in input:
    if key(item) in table:
        use table[key(item)]
    else:
        create an entry
    update the entry
```

The details change, but the rhythm is the same: **read what you have stored, then update it for the future**.

A useful design question is: what is the smallest value that answers the question? If you only need to know whether a value appeared, a set or a boolean is enough. If you need to know where it appeared, store an index. If you need to know how often, store a count. Storing more than you need makes the code noisier and uses more memory.

## The complement trick

**Pair Sum** is the cleanest example. For each value, compute the number you would need to reach the target. If that number is already in the map, you found a pair.

```text
target = 9

value 2 -> need 7 -> map has no 7 -> store 2 at index 0
value 7 -> need 2 -> map has 2 at index 0 -> return [0, 1]
```

Check before insert. If you insert first, a value can pair with its own index when the target is twice that value.

That "check first, then store" order is worth saying out loud in an interview. It shows you understand the subtle case rather than just memorizing the code.

## Running sums

Maps are also useful for cumulative totals. If the sum of the first `i` items is `S`, and an earlier prefix sum was `S - target`, then the items between those two positions add up to `target`.

```text
prefix sums: 0, 3, 5, 11, 14
target: 6

at 11: 11 - 6 = 5, and 5 appeared earlier
       so the items after that earlier position sum to 6
```

This is **Target Totals** and the foundation of many subarray problems. The map stores how many times each prefix sum has appeared, because different starting positions can produce the same running total.

## Sets versus maps

Use a **set** when the answer only depends on presence:

- Have I seen this value?
- Is this word in the dictionary?
- Which values are unique?

Use a **map** when you need extra information:

- At which index did I see this value?
- How many times did it appear?
- Which group does this value belong to?

Both are average `O(1)` per operation. The difference is what you choose to remember.

## Collisions, briefly

Two different keys can land in the same bucket. The table handles this by storing multiple entries in that bucket and checking which key matches. With a good hash function, buckets stay small and lookups stay near `O(1)`. With a poor one, many keys pile into one bucket and lookups degrade toward `O(n)`.

In an interview, say "average `O(1)`" and move on. You do not need to implement a hash function unless the problem asks. If the interviewer wants the worst case, say that collisions can make it `O(n)`.

## Algorithms to learn with hash maps

A hash map is a supporting structure more often than the star of the problem. These are the patterns worth connecting to it:

- **Frequency counting** — Count occurrences in one pass, then answer questions about duplicates, majorities, or anagrams. Practice with **Letter Tally** and **Majority Value**.
- **Complement lookup** — Store what you have seen and check for the value that completes the current one. This is **Pair Sum** and many variants.
- **Seen sets and deduplication** — Remember visited values or nodes so you never process the same thing twice. This appears in **Duplicate Check**, cycle detection, and graph traversal.
- **Grouping by a computed key** — Build a key such as a sorted word or a remainder, then group values that share it. This is the idea behind anagram grouping.
- **Prefix-sum lookup** — Store running totals and their frequencies to count subarrays that hit a target. This is **Target Totals**.
- **Memoization** — Store the answer to a repeated subproblem so recursion does not recompute it. This is the bridge to dynamic programming.
- **Adjacency sets** — Store each graph node's neighbors in a set when you need fast edge membership. Adjacency lists and graphs use this heavily.

If you can count, remember, and look up by key, you have the core skill those algorithms need.

## When a hash map is the wrong choice

A hash map is not sorted. If you need the smallest key, the next key, or a range of keys, a sorted array or a balanced tree is a better fit. If memory is extremely tight, the overhead of a hash table may matter. And if the input is already sorted, two pointers can sometimes solve the same problem with `O(1)` extra space.

The question is not "can I use a map?" It is "what operation am I trying to make cheap?"
