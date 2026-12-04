package judge

import (
	"fmt"
	"strings"
)

func goHarness(signature Signature) (string, error) {
	args := make([]string, 0, len(signature.Params))
	decode := strings.Builder{}
	mutated := strings.Builder{}

	for _, param := range signature.Params {
		expression, ok := goDecodeExpression(param.Type, param.Name)
		if !ok {
			return "", fmt.Errorf("unsupported Go parameter type %q", param.Type)
		}

		args = append(args, param.Name)
		fmt.Fprintf(&decode, "\t%s := %s\n", param.Name, expression)
	}

	for _, name := range signature.Mutates {
		fmt.Fprintf(
			&mutated,
			"\tmutated[%q] = encodeValue(%s)\n",
			name,
			name,
		)
	}

	call := fmt.Sprintf("\tresult := solution.%s(%s)", signature.Method, strings.Join(args, ", "))
	if signature.Returns == "void" {
		call = fmt.Sprintf(
			"\tsolution.%s(%s)\n\tvar result any",
			signature.Method,
			strings.Join(args, ", "),
		)
	}

	source := strings.NewReplacer(
		"__CLASS__", signature.ClassName,
		"__DECODE__", decode.String(),
		"__CALL__", call,
		"__MUTATED__", mutated.String(),
	).Replace(goHarnessTemplate)

	return source, nil
}

func goTypeName(valueType string) string {
	switch valueType {
	case "int":
		return "int"
	case "long":
		return "int64"
	case "double":
		return "float64"
	case "boolean":
		return "bool"
	case "string":
		return "string"
	case "char":
		return "rune"
	case "int[]":
		return "[]int"
	case "long[]":
		return "[]int64"
	case "double[]":
		return "[]float64"
	case "boolean[]":
		return "[]bool"
	case "string[]":
		return "[]string"
	case "int[][]":
		return "[][]int"
	case "string[][]":
		return "[][]string"
	case "ListNode":
		return "*ListNode"
	case "TreeNode":
		return "*TreeNode"
	default:
		return valueType
	}
}

func goDecodeExpression(valueType, name string) (string, bool) {
	switch valueType {
	case "char":
		return fmt.Sprintf("decodeChar(input, %q)", name), true
	case "ListNode":
		return fmt.Sprintf("decodeListNode(input, %q)", name), true
	case "TreeNode":
		return fmt.Sprintf("decodeTreeNode(input, %q)", name), true
	case "int", "long", "double", "boolean", "string",
		"int[]", "long[]", "double[]", "boolean[]", "string[]",
		"int[][]", "string[][]":
		return fmt.Sprintf("decodeValue[%s](input, %q)", goTypeName(valueType), name), true
	default:
		return "", false
	}
}
