import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Set;

/** Typed JSON helpers used by the generated Java harness. */
final class Json {
    static final Gson GSON = new Gson();

    private Json() {}

    static JsonElement valueOf(Object value) {
        if (value == null) {
            return JsonNull.INSTANCE;
        }
        if (value instanceof ListNode) {
            return GSON.toJsonTree(dumpList((ListNode) value));
        }
        if (value instanceof TreeNode) {
            return GSON.toJsonTree(dumpTree((TreeNode) value));
        }
        return GSON.toJsonTree(value);
    }

    static int integer(JsonObject input, String name) {
        return required(input, name).getAsInt();
    }

    static long longValue(JsonObject input, String name) {
        return required(input, name).getAsLong();
    }

    static double doubleValue(JsonObject input, String name) {
        return required(input, name).getAsDouble();
    }

    static boolean bool(JsonObject input, String name) {
        return required(input, name).getAsBoolean();
    }

    static String string(JsonObject input, String name) {
        JsonElement value = required(input, name);
        return value.isJsonNull() ? null : value.getAsString();
    }

    static char character(JsonObject input, String name) {
        String value = string(input, name);
        return value == null || value.isEmpty() ? '\0' : value.charAt(0);
    }

    static int[] intArray(JsonObject input, String name) {
        return array(input, name, int[].class);
    }

    static long[] longArray(JsonObject input, String name) {
        return array(input, name, long[].class);
    }

    static double[] doubleArray(JsonObject input, String name) {
        return array(input, name, double[].class);
    }

    static boolean[] booleanArray(JsonObject input, String name) {
        return array(input, name, boolean[].class);
    }

    static String[] stringArray(JsonObject input, String name) {
        return array(input, name, String[].class);
    }

    static int[][] intMatrix(JsonObject input, String name) {
        return array(input, name, int[][].class);
    }

    static String[][] stringMatrix(JsonObject input, String name) {
        return array(input, name, String[][].class);
    }

    static ListNode listNode(JsonObject input, String name) {
        JsonElement value = required(input, name);
        if (value.isJsonNull()) {
            return null;
        }

        ListNode head = null;
        ListNode tail = null;
        for (JsonElement item : value.getAsJsonArray()) {
            ListNode node = new ListNode(item.getAsInt());
            if (head == null) {
                head = node;
            } else {
                tail.next = node;
            }
            tail = node;
        }
        return head;
    }

    static TreeNode treeNode(JsonObject input, String name) {
        JsonElement value = required(input, name);
        if (value.isJsonNull()) {
            return null;
        }

        JsonArray values = value.getAsJsonArray();
        if (values.isEmpty()) {
            return null;
        }

        TreeNode root = new TreeNode(values.get(0).getAsInt());
        List<TreeNode> queue = new ArrayList<>();
        queue.add(root);
        int queueIndex = 0;
        int index = 1;

        while (queueIndex < queue.size() && index < values.size()) {
            TreeNode node = queue.get(queueIndex);
            queueIndex += 1;

            if (index < values.size()) {
                JsonElement item = values.get(index);
                if (!item.isJsonNull()) {
                    node.left = new TreeNode(item.getAsInt());
                    queue.add(node.left);
                }
                index += 1;
            }

            if (index < values.size()) {
                JsonElement item = values.get(index);
                if (!item.isJsonNull()) {
                    node.right = new TreeNode(item.getAsInt());
                    queue.add(node.right);
                }
                index += 1;
            }
        }

        return root;
    }

    private static JsonElement required(JsonObject input, String name) {
        JsonElement value = input.get(name);
        if (value == null) {
            throw new IllegalArgumentException("Missing input parameter \"" + name + "\"");
        }
        return value;
    }

    private static <T> T array(JsonObject input, String name, Class<T> type) {
        JsonElement value = required(input, name);
        if (value.isJsonNull()) {
            return null;
        }
        return GSON.fromJson(value, type);
    }

    private static List<Integer> dumpList(ListNode node) {
        List<Integer> values = new ArrayList<>();
        Set<ListNode> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        while (node != null) {
            if (!seen.add(node)) {
                break;
            }
            values.add(node.val);
            node = node.next;
        }
        return values;
    }

    private static List<Integer> dumpTree(TreeNode root) {
        List<Integer> values = new ArrayList<>();
        if (root == null) {
            return values;
        }

        List<TreeNode> queue = new ArrayList<>();
        Set<TreeNode> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        queue.add(root);
        int index = 0;

        while (index < queue.size()) {
            TreeNode node = queue.get(index);
            index += 1;
            if (node == null) {
                values.add(null);
                continue;
            }
            if (!seen.add(node)) {
                break;
            }
            values.add(node.val);
            queue.add(node.left);
            queue.add(node.right);
        }

        while (!values.isEmpty() && values.get(values.size() - 1) == null) {
            values.remove(values.size() - 1);
        }
        return values;
    }
}
