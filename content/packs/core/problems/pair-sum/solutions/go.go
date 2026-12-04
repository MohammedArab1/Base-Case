package main

type Solution struct{}

func (s *Solution) pairSum(nums []int, target int) []int {
	seen := map[int]int{}

	for index, value := range nums {
		complement := target - value
		if first, ok := seen[complement]; ok {
			if first < index {
				return []int{first, index}
			}
			return []int{index, first}
		}
		seen[value] = index
	}

	return []int{}
}
