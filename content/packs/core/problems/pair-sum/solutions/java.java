import java.util.HashMap;
import java.util.Map;

public class Solution {
    public int[] pairSum(int[] nums, int target) {
        Map<Integer, Integer> seen = new HashMap<>();

        for (int index = 0; index < nums.length; index += 1) {
            int complement = target - nums[index];
            Integer first = seen.get(complement);

            if (first != null) {
                return first < index ? new int[] { first, index } : new int[] { index, first };
            }

            seen.put(nums[index], index);
        }

        return new int[0];
    }
}
