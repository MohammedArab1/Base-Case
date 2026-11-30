package judge

import (
	"fmt"
	"strconv"
	"strings"
)

// javaHarnessTemplate is a plain Java program. It never receives expected
// outputs: the judge sends one test input and compares the encoded result.
// User stdout/stderr are teed to the process stderr (so the judge's output cap
// still applies) while being captured for the response.
const javaHarnessTemplate = `import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.ByteArrayOutputStream;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;

public final class Harness {
    private static final String CLASS_NAME = __CLASS_NAME__;
    private static final String METHOD_NAME = __METHOD_NAME__;
    private static final Class<?>[] PARAM_CLASSES = new Class<?>[] { __PARAM_CLASSES__ };

    public static void main(String[] args) {
        PrintStream protocol = new PrintStream(
            new FileOutputStream(FileDescriptor.out),
            true,
            StandardCharsets.UTF_8
        );
        ByteArrayOutputStream userStdout = new ByteArrayOutputStream();
        ByteArrayOutputStream userStderr = new ByteArrayOutputStream();
        PrintStream originalStderr = System.err;
        System.setOut(new PrintStream(
            new TeeOutputStream(originalStderr, userStdout),
            true,
            StandardCharsets.UTF_8
        ));
        System.setErr(new PrintStream(
            new TeeOutputStream(originalStderr, userStderr),
            true,
            StandardCharsets.UTF_8
        ));
        long started = System.nanoTime();

        try {
            String raw = new String(System.in.readAllBytes(), StandardCharsets.UTF_8);
            JsonObject payload = JsonParser.parseString(raw).getAsJsonObject();
            JsonObject input = payload.getAsJsonObject("input");
__DECODE__
            Object[] callArgs = new Object[] { __ARGS__ };
            Class<?> solutionClass = Class.forName(CLASS_NAME);
            Constructor<?> constructor = solutionClass.getDeclaredConstructor();
            constructor.setAccessible(true);
            Object instance = constructor.newInstance();
            Method method;
            try {
                method = solutionClass.getMethod(METHOD_NAME, PARAM_CLASSES);
            } catch (NoSuchMethodException missingPublicMethod) {
                method = solutionClass.getDeclaredMethod(METHOD_NAME, PARAM_CLASSES);
            }
            method.setAccessible(true);
            Object result = method.invoke(
                Modifier.isStatic(method.getModifiers()) ? null : instance,
                callArgs
            );

            System.out.flush();
            System.err.flush();

            JsonObject mutated = new JsonObject();
__MUTATED__
            JsonObject response = new JsonObject();
            response.addProperty("ok", true);
            response.add("result", Json.valueOf(result));
            response.add("mutated", mutated);
            response.addProperty("userStdout", userStdout.toString(StandardCharsets.UTF_8));
            response.addProperty("userStderr", userStderr.toString(StandardCharsets.UTF_8));
            response.addProperty("durationMs", (System.nanoTime() - started) / 1_000_000.0);
            protocol.println(Json.GSON.toJson(response));
            protocol.flush();
            Runtime.getRuntime().halt(0);
        } catch (InvocationTargetException invocation) {
            Throwable cause = invocation.getCause() == null ? invocation : invocation.getCause();
            fail(protocol, cause, started, userStdout, userStderr);
        } catch (Throwable error) {
            fail(protocol, error, started, userStdout, userStderr);
        }
    }

    private static void fail(
        PrintStream protocol,
        Throwable error,
        long started,
        ByteArrayOutputStream userStdout,
        ByteArrayOutputStream userStderr
    ) {
        JsonObject detail = new JsonObject();
        String simpleName = error.getClass().getSimpleName();
        detail.addProperty("type", simpleName.isEmpty() ? error.getClass().getName() : simpleName);
        detail.addProperty("message", String.valueOf(error.getMessage()));
        detail.addProperty("stack", stack(error));
        detail.addProperty("userLine", userLine(error));

        JsonObject response = new JsonObject();
        response.addProperty("ok", false);
        response.add("error", detail);
        response.addProperty("userStdout", userStdout.toString(StandardCharsets.UTF_8));
        response.addProperty("userStderr", userStderr.toString(StandardCharsets.UTF_8));
        response.addProperty("durationMs", (System.nanoTime() - started) / 1_000_000.0);
        protocol.println(Json.GSON.toJson(response));
        protocol.flush();
        Runtime.getRuntime().halt(0);
    }

    private static String stack(Throwable error) {
        StringWriter writer = new StringWriter();
        error.printStackTrace(new PrintWriter(writer));
        StringBuilder builder = new StringBuilder();
        for (String line : writer.toString().split("\\R")) {
            if (line.contains("Harness.java") || line.contains("jdk.internal.reflect.")) {
                continue;
            }
            builder.append(line).append('\n');
        }
        return builder.toString();
    }

    private static int userLine(Throwable error) {
        for (StackTraceElement frame : error.getStackTrace()) {
            String className = frame.getClassName();
            String file = frame.getFileName();
            if (file == null
                || file.equals("Harness.java")
                || file.equals("Json.java")
                || file.equals("ListNode.java")
                || file.equals("TreeNode.java")
                || className.startsWith("java.")
                || className.startsWith("jdk.")
                || className.startsWith("com.google.gson.")) {
                continue;
            }
            return frame.getLineNumber();
        }
        return 0;
    }

    private static final class TeeOutputStream extends OutputStream {
        private final OutputStream copy;
        private final ByteArrayOutputStream capture;

        TeeOutputStream(OutputStream copy, ByteArrayOutputStream capture) {
            this.copy = copy;
            this.capture = capture;
        }

        @Override
        public void write(int value) throws IOException {
            capture.write(value);
            copy.write(value);
        }

        @Override
        public void write(byte[] values, int offset, int length) throws IOException {
            capture.write(values, offset, length);
            copy.write(values, offset, length);
        }

        @Override
        public void flush() throws IOException {
            copy.flush();
        }

        @Override
        public void close() throws IOException {
            copy.flush();
        }
    }
}
`

func javaHarness(signature Signature) (string, error) {
	classes := make([]string, 0, len(signature.Params))
	args := make([]string, 0, len(signature.Params))
	decode := strings.Builder{}
	mutated := strings.Builder{}

	for _, param := range signature.Params {
		classLiteral, ok := javaClassLiteral(param.Type)
		if !ok {
			return "", fmt.Errorf("unsupported Java parameter type %q", param.Type)
		}

		helper, ok := javaDecodeHelper(param.Type)
		if !ok {
			return "", fmt.Errorf("unsupported Java parameter type %q", param.Type)
		}

		classes = append(classes, classLiteral)
		args = append(args, param.Name)
		fmt.Fprintf(
			&decode,
			"            %s %s = Json.%s(input, %s);\n",
			javaTypeName(param.Type),
			param.Name,
			helper,
			strconv.Quote(param.Name),
		)
	}

	for _, name := range signature.Mutates {
		fmt.Fprintf(
			&mutated,
			"            mutated.add(%s, Json.valueOf(%s));\n",
			strconv.Quote(name),
			name,
		)
	}

	source := strings.NewReplacer(
		"__CLASS_NAME__", javaStringLiteral(signature.ClassName),
		"__METHOD_NAME__", javaStringLiteral(signature.Method),
		"__PARAM_CLASSES__", strings.Join(classes, ", "),
		"__DECODE__", decode.String(),
		"__ARGS__", strings.Join(args, ", "),
		"__MUTATED__", mutated.String(),
	).Replace(javaHarnessTemplate)

	return source, nil
}

func javaStringLiteral(value string) string {
	return strconv.Quote(value)
}

func javaTypeName(valueType string) string {
	switch valueType {
	case "string":
		return "String"
	case "int[]":
		return "int[]"
	case "long[]":
		return "long[]"
	case "double[]":
		return "double[]"
	case "boolean[]":
		return "boolean[]"
	case "string[]":
		return "String[]"
	case "int[][]":
		return "int[][]"
	case "string[][]":
		return "String[][]"
	default:
		return valueType
	}
}

func javaClassLiteral(valueType string) (string, bool) {
	switch valueType {
	case "int":
		return "int.class", true
	case "long":
		return "long.class", true
	case "double":
		return "double.class", true
	case "boolean":
		return "boolean.class", true
	case "string":
		return "String.class", true
	case "char":
		return "char.class", true
	case "int[]":
		return "int[].class", true
	case "long[]":
		return "long[].class", true
	case "double[]":
		return "double[].class", true
	case "boolean[]":
		return "boolean[].class", true
	case "string[]":
		return "String[].class", true
	case "int[][]":
		return "int[][].class", true
	case "string[][]":
		return "String[][].class", true
	case "ListNode":
		return "ListNode.class", true
	case "TreeNode":
		return "TreeNode.class", true
	default:
		return "", false
	}
}

func javaDecodeHelper(valueType string) (string, bool) {
	switch valueType {
	case "int":
		return "integer", true
	case "long":
		return "longValue", true
	case "double":
		return "doubleValue", true
	case "boolean":
		return "bool", true
	case "string":
		return "string", true
	case "char":
		return "character", true
	case "int[]":
		return "intArray", true
	case "long[]":
		return "longArray", true
	case "double[]":
		return "doubleArray", true
	case "boolean[]":
		return "booleanArray", true
	case "string[]":
		return "stringArray", true
	case "int[][]":
		return "intMatrix", true
	case "string[][]":
		return "stringMatrix", true
	case "ListNode":
		return "listNode", true
	case "TreeNode":
		return "treeNode", true
	default:
		return "", false
	}
}
