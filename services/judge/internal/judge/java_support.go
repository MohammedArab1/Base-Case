package judge

import _ "embed"

// The Java harness is compiled from a small set of support files. They are
// embedded in the judge binary so a run only needs the pinned JDK on disk.
// Gson is bundled because the JDK has no public JSON API.
//
//go:embed java/ListNode.java
var javaListNodeSource string

//go:embed java/TreeNode.java
var javaTreeNodeSource string

//go:embed java/Json.java
var javaJSONSource string

//go:embed assets/gson-2.15.0.jar
var javaGsonJar []byte
