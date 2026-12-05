# Complexity and Big O

Big O answers one practical question: **if the input gets bigger, how much slower does this approach get?**

That question matters because interview problems are judged on inputs much larger than the examples. A solution that feels instant on ten items can time out on a hundred thousand. Big O is the vocabulary for spotting that before you run the code.

It is not a stopwatch. Two machines can run the same program at different speeds, and a single measurement depends on the language, the compiler, and what else is running. Big O ignores those details and looks at the shape of the growth instead. That is what makes it useful across languages and machines.

## The 20% you need

If you remember only a handful of ideas, remember these:

- Count how many times the work grows when the input doubles.
- Drop constant multipliers and small extra terms.
- A single pass is usually `O(n)`; a loop inside a loop over the same data is often `O(n²)`.
- Halving a range each step gives `O(log n)`.
- Sorting usually costs `O(n log n)`.
- Recursion uses stack space proportional to its depth.
- Improving time often costs extra memory, and that trade-off is worth naming out loud.

The rest of this lesson explains why those rules are true and how to apply them without overthinking.

## Counting steps instead of timing them

Imagine you have a list of `n` numbers and want the largest one.

```text
numbers:  [4, 9, 2, 7]
           ^  ^  ^  ^
visit:     1  2  3  4
```

You look at every number once. Double the list, and you do twice as much work. That is **linear** growth, written `O(n)`.

Now imagine comparing every pair:

```text
for each number i:
    for each number j:
        compare numbers[i] and numbers[j]
```

For `n = 4` there are 16 comparisons. For `n = 8` there are 64. The work grows with the square of the input, so this is `O(n²)`. The important part is not the exact count. It is that doubling the input quadruples the work.

## Dropping constants

Suppose a function performs `3n + 5` steps. When `n` is one million, the `5` is irrelevant, and the `3` is just a fixed multiplier. We write `O(n)`.

This does not mean constants never matter. A single `O(n)` pass with a huge constant can lose to a more careful `O(n log n)` sort on small inputs in practice. Big O is a model for large inputs, not a promise about every input size. In an interview, use it to compare approaches, then mention practical details if they matter.

```text
growth, from gentle to steep

O(1)        ▁▁▁▁▁▁▁▁▁▁
O(log n)    ▁▂▃▄▅▆▇██
O(n)        ▁▂▃▄▅▆▇█
O(n log n)  ▁▂▃▅▆███
O(n²)       ▁▂▄▇████
O(2ⁿ)       ▁▂▄█████
```

The vertical axis is work; the horizontal axis is input size. The small differences near the left become enormous near the right.

## A worked trade-off: Pair Sum

The problem **Pair Sum** asks for two numbers in a list that add up to a target.

The direct idea checks every pair:

```text
for i in range(n):
    for j in range(i + 1, n):
        if nums[i] + nums[j] == target:
            return [i, j]
```

That is `O(n²)` time and `O(1)` extra space.

The better idea remembers values already seen in a hash map. For each value, check whether its complement is already stored. That is one pass:

```text
nums = [2, 7, 11, 15], target = 9

value 2: complement 7 -> not seen -> store 2
value 7: complement 2 -> seen at index 0 -> return [0, 1]
```

This is `O(n)` time and `O(n)` extra space. You traded memory for speed. That trade-off is the heart of many interview solutions, and naming it is often more impressive than reciting a complexity table.

## The patterns you will see again

Most coding lessons in this track use one of a small number of cost shapes:

- A single scan of an array or string: `O(n)`.
- A scan with a hash-map lookup at each step: still `O(n)` on average, with `O(n)` extra space.
- Two pointers that each move across the input once: `O(n)`.
- A sliding window that adds and removes each item once: `O(n)`.
- Halving a sorted range: `O(log n)`.
- Sorting first: usually `O(n log n)`.
- A loop inside a loop over the same input: often `O(n²)`.
- Trying every subset: `O(2ⁿ)`.
- Recursion: add the call-stack depth to the space cost.

When a new problem appears, ask which of these shapes it resembles. That is usually faster than starting from an empty page.

## Space complexity is real complexity

Time is only half of the story. Space counts the extra memory an algorithm needs beyond its input.

A few common cases:

- A few variables: `O(1)`.
- A hash map with one entry per input item: `O(n)`.
- A copy of the input: `O(n)`.
- A recursion tree of depth `d`: `O(d)` stack space.
- A two-dimensional DP table: `O(rows × columns)`.

Sometimes the recursive version is clearer but uses more stack space. Sometimes the iterative version is faster but harder to read. Say which one you chose and why.

## What to say in an interview

Start with the simple approach and its cost. Then explain what is too slow and what change fixes it.

> "The nested loop is O(n²). I can remove the inner loop with a hash map, which makes it O(n) time and O(n) space. If memory is tight, I could sort first and use two pointers for O(n log n) time and O(1) extra space."

That sentence is more useful than a memorized table because it shows the reasoning behind the table. It also gives the interviewer a chance to steer you toward the trade-off they care about.

## How this connects to the rest of the track

Every data-structure lesson asks what operations are cheap. Every algorithm lesson asks how many times those operations run. Big O is the bridge between the two.

When you learn a new structure, write down its costs:

- Array index access: `O(1)`.
- Hash-map lookup: `O(1)` average.
- Stack push/pop: `O(1)`.
- Queue enqueue/dequeue: `O(1)`.
- Heap push/pop: `O(log n)`.
- Balanced-tree search: `O(log n)`.
- Linked-list access by position: `O(n)`.

Then, when an algorithm uses that structure, multiply the number of operations by their cost. That is usually enough to estimate the whole solution.
