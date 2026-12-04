package judge

import "testing"

func TestMemoryFailureDetection(t *testing.T) {
	cases := []struct {
		language string
		stderr   string
		want     bool
	}{
		{"go", "fatal error: out of memory", true},
		{"go", "runtime: VirtualAlloc of 2097152 bytes failed with errno=1455", true},
		{"go", "runtime: cannot allocate memory", true},
		{"java", "java.lang.OutOfMemoryError: Java heap space", true},
		{"python", "MemoryError", true},
		{"typescript", "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", true},
		{"go", "panic: index out of range", false},
		{"python", "ValueError: bad input", false},
		{"", "fatal error: out of memory", false},
	}

	for _, test := range cases {
		if got := memoryFailure(test.language, test.stderr); got != test.want {
			t.Errorf("memoryFailure(%q, %q) = %v, want %v", test.language, test.stderr, got, test.want)
		}
	}
}
