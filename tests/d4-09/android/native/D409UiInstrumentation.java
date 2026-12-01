package local.gxtodo.replica;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Point;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.view.inspector.WindowInspector;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.TextView;
import local.gxtodo.d403preview.BuildInfo;
import local.gxtodo.d403preview.NativeTimerStore;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Independent APK: never extends, embeds, or changes the frozen D408 test suite. */
public final class D409UiInstrumentation extends Instrumentation {
    interface Checked { JSONObject run() throws Exception; }
    interface Condition { boolean ready() throws Exception; }
    Context target;
    Bundle args;
    Activity current;
    File evidence;
    String phase, mode, caseId = "setup";
    int width, inputSequence;
    final JSONArray cases = new JSONArray(), screenshots = new JSONArray();

    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); args = arguments == null ? new Bundle() : arguments; start(); }
    @Override public void onStart() {
        target = getTargetContext();
        phase = args.getString("phase", "invalid");
        evidence = new File(target.getFilesDir(), "d409-evidence");
        evidence.mkdirs();
        try {
            check("local.gxtodo.d408candidate".equals(target.getPackageName()), "isolated target package");
            check(phase.matches("ui-(360|412)-(gestural|threebutton)"), "explicit matrix phase required");
            check(BuildInfo.SOURCE_SHA.equals(args.getString("sourceSHA")), "same source as runner");
            check(BuildInfo.RUN_ID.equals(args.getString("runId")), "same Actions run");
            check(BuildInfo.RUN_ATTEMPT.equals(args.getString("runAttempt")), "same Actions attempt");
            width = Integer.parseInt(phase.split("-")[1]); mode = phase.split("-")[2];
            check("1".equals(shell("getprop ro.kernel.qemu").trim()), "official isolated emulator required");
            int actualMode = Settings.Secure.getInt(target.getContentResolver(), "navigation_mode", -1);
            check(actualMode == (mode.equals("gestural") ? 2 : 0), "observed navigation_mode matches phase");
            check(target.getResources().getDisplayMetrics().densityDpi == 160, "matrix density 160");
            AccessibilityServiceInfo service = getUiAutomation().getServiceInfo();
            service.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS | AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
            getUiAutomation().setServiceInfo(service);
            shell("input keyevent 224"); shell("wm dismiss-keyguard");
            D409UiChecks.run(this);
        } catch (Throwable failure) { fail("phase-abort", failure); }
        int failures = 0;
        for (int i = 0; i < cases.length(); i++) if (!cases.optJSONObject(i).optBoolean("passed")) failures++;
        try {
            JSONObject report = identity().put("phase", phase).put("width", width).put("navigationMode", mode)
                .put("deviceSdk", android.os.Build.VERSION.SDK_INT).put("deviceFingerprint", android.os.Build.FINGERPRINT)
                .put("caseCount", cases.length()).put("failureCount", failures).put("passed", failures == 0)
                .put("cases", cases).put("screenshots", screenshots);
            write(new File(evidence, "result-" + phase + ".json"), report.toString(2));
            Bundle result = new Bundle(); result.putString("d409_result", report.toString()); finish(failures == 0 ? 0 : 1, result);
        } catch (Throwable failure) { Bundle result = new Bundle(); result.putString("d409_report_error", failure.toString()); finish(2, result); }
    }
    JSONObject identity() throws Exception {
        return new JSONObject().put("packageName", target.getPackageName()).put("sourceSHA", BuildInfo.SOURCE_SHA)
            .put("runId", BuildInfo.RUN_ID).put("runAttempt", BuildInfo.RUN_ATTEMPT)
            .put("versionName", BuildInfo.VERSION_NAME).put("versionCode", BuildInfo.VERSION_CODE)
            .put("syntheticOnly", true).put("emulatorEvidence", true).put("suite", "d409-native-ui");
    }
    void test(String id, Checked body) {
        caseId = id; long started = SystemClock.elapsedRealtime();
        try { JSONObject result=body.run();cases.put(new JSONObject().put("name", "D409-" + phase + "-" + id).put("passed", true)
            .put("durationMs", SystemClock.elapsedRealtime() - started).put("evidence", result)); }
        catch (Throwable failure) { fail(id, failure); }
    }
    void fail(String id, Throwable failure) {
        try {
            StringWriter stack = new StringWriter(); failure.printStackTrace(new PrintWriter(stack));
            JSONObject row = new JSONObject().put("name", "D409-" + phase + "-" + id).put("passed", false)
                .put("error", failure.toString()).put("stack", stack.toString()); cases.put(row);
            try { shot("failure-" + id); write(new File(evidence, phase + "-" + id + "-window.txt"), shell("dumpsys window")); }
            catch (Throwable diagnostic) { row.put("diagnosticError", diagnostic.toString()); }
        } catch (Exception ignored) { }
    }
    static void check(boolean value, String message) { if (!value) throw new AssertionError(message); }
    void until(String label, long timeout, Condition condition) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeout;
        while (SystemClock.elapsedRealtime() < deadline) { if (condition.ready()) return; SystemClock.sleep(100); }
        throw new AssertionError("timeout: " + label);
    }
    Activity launch(Class<?> type) throws Exception {
        current = startActivitySync(new Intent(target, type).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        awaitForeground(current); return current;
    }
    void awaitForeground(Activity activity) throws Exception {
        until("focused " + activity.getClass().getSimpleName(), 15000, () -> {
            boolean[] result = {false}; runOnMainSync(() -> result[0] = !activity.isDestroyed() && activity.hasWindowFocus() && activity.getWindow().getDecorView().isShown()); return result[0];
        });
    }
    WebView host() throws Exception {
        D408Activity page = (D408Activity) launch(D408Activity.class); WebView web = page.previewWebView();
        until("candidate workspace ready", 20000, () -> "true".equals(js(web, "!!window.D4Prototype&&!!window.DemoMobileControls&&document.documentElement.dataset.nativeReminders==='saved'")));
        check(Integer.parseInt(js(web, "innerWidth")) == width, "observed CSS viewport width"); return web;
    }
    void route(WebView web, String route) throws Exception { js(web, "D4Prototype.navigate(" + JSONObject.quote(route) + ");DemoMobileControls.nav(false)"); waitForIdleSync(); SystemClock.sleep(200); }
    String js(WebView web, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1); String[] output = {null};
        runOnMainSync(() -> web.evaluateJavascript(script, value -> { output[0] = value; done.countDown(); }));
        check(done.await(15, TimeUnit.SECONDS), "WebView callback"); return output[0];
    }
    JSONObject request(JSONObject input) throws Exception {
        CountDownLatch done = new CountDownLatch(1); JSONObject[] value = {null}; String[] error = {null};
        NativeTimerStore.request(target, input.toString(), (result, failure) -> { value[0] = result; error[0] = failure; done.countDown(); });
        check(done.await(15, TimeUnit.SECONDS), "native timer request"); check(error[0] == null, "timer error: " + error[0]); return value[0];
    }
    JSONObject state() throws Exception { return request(new JSONObject().put("op", "snapshot")); }
    JSONObject command(String action, JSONObject values) throws Exception {
        return request(new JSONObject().put("op", "command").put("action", action).put("values", values)
            .put("commandId", "d409-test:" + UUID.randomUUID()).put("expectedRevision", state().getLong("revision")));
    }
    void configure() throws Exception { command("reset", new JSONObject()); command("configure", new JSONObject().put("mode", "countup").put("durationMinutes", 25).put("breakMinutes", 5).put("taskId", "")); }
    View findId(int id) { return find(view -> view.getId() == id); }
    View findTag(String tag) { return find(view -> tag.equals(view.getTag())); }
    interface ViewMatch { boolean matches(View view); }
    View find(ViewMatch match) {
        View[] found = {null}; runOnMainSync(() -> {
            List<View> roots = WindowInspector.getGlobalWindowViews();
            for (int i = roots.size() - 1; i >= 0 && found[0] == null; i--) found[0] = descend(roots.get(i), match);
        }); return found[0];
    }
    View descend(View root, ViewMatch match) {
        if (!root.isShown()) return null;
        if (match.matches(root)) return root;
        if (root instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) root).getChildCount(); i++) { View found = descend(((ViewGroup) root).getChildAt(i), match); if (found != null) return found; }
        return null;
    }
    String text(View view) { check(view instanceof TextView, "TextView required"); String[] value = {null}; runOnMainSync(() -> value[0] = ((TextView) view).getText().toString()); return value[0]; }
    void nativeTap(int id) throws Exception { View view = findId(id); check(view != null, "native id " + id); tap(view); }
    void tagTap(String tag) throws Exception { View view = findTag(tag); check(view != null, "native tag " + tag); tap(view); }
    void nativeReveal(int id) throws Exception { View view=findId(id);check(view!=null,"native screenshot target "+id);runOnMainSync(()->view.requestRectangleOnScreen(new Rect(0,0,view.getWidth(),view.getHeight()),true));waitForIdleSync();SystemClock.sleep(160); }
    void tap(View view) throws Exception {
        runOnMainSync(() -> { check(view.isEnabled(), "enabled target"); view.requestRectangleOnScreen(new Rect(0, 0, view.getWidth(), view.getHeight()), true); });
        waitForIdleSync(); SystemClock.sleep(160); Rect visible = new Rect(); Rect box = new Rect(); int[] location = new int[2];
        runOnMainSync(() -> {
            check(view.getLocalVisibleRect(visible), "visible native touch target");
            view.getLocationOnScreen(location); box.set(visible); box.offset(location[0], location[1]);
        });
        // Dialog roots have their own screen origin; a root-relative rectangle is not an input coordinate.
        write(new File(evidence, String.format(Locale.ROOT, "%s-native-target-%04d.json", phase, inputSequence + 1)),
            identity().put("phase", phase).put("case", caseId).put("id", view.getId()).put("tag", String.valueOf(view.getTag()))
                .put("localVisible", visible.toShortString()).put("locationOnScreen", new JSONArray().put(location[0]).put(location[1]))
                .put("screenVisible", box.toShortString()).toString(2));
        gesture(box.exactCenterX(), box.exactCenterY(), box.exactCenterX(), box.exactCenterY(), 60, "native-tap");
    }
    void replaceText(EditText field, String value) throws Exception {
        check(field != null, "native editable target");
        JSONArray observations = new JSONArray(), keys = new JSONArray();
        int sequence = inputSequence + 1;
        try {
            observations.put(inputObservation(field).put("stage", "before-tap"));
            tap(field);
            awaitInput(field, observations, "focused-ime-ready", 8000, 250, row ->
                row.getBoolean("focused") && row.getBoolean("windowFocused") && row.getBoolean("shown")
                    && row.getBoolean("imeVisible") && row.getBoolean("inputActive") && row.getBoolean("acceptingText"));
            long now = SystemClock.uptimeMillis(); sendKeyDownUpSync(KeyEvent.KEYCODE_MOVE_END);
            keys.put(new JSONObject().put("key", "MOVE_END").put("startedAt", now).put("returnedAt", SystemClock.uptimeMillis()));
            awaitInput(field, observations, "cursor-at-end", 5000, 150, row ->
                row.getBoolean("focused") && row.getInt("selectionStart") == row.getString("text").length()
                    && row.getInt("selectionEnd") == row.getString("text").length());
            int charactersToDelete = inputObservation(field).getString("text").length();
            for (int i = 0; i < charactersToDelete; i++) {
                now = SystemClock.uptimeMillis(); sendKeyDownUpSync(KeyEvent.KEYCODE_DEL);
                keys.put(new JSONObject().put("key", "DEL").put("startedAt", now).put("returnedAt", SystemClock.uptimeMillis()));
                int remainingCharacters = charactersToDelete - i - 1;
                awaitInput(field, observations, "existing-text-shortened", 5000, 0, row ->
                    row.getBoolean("focused") && row.getString("text").length() == remainingCharacters);
            }
            awaitInput(field, observations, "text-cleared", 5000, 0, row -> row.getBoolean("focused") && row.getString("text").isEmpty());
            if (!value.isEmpty()) {
                now = SystemClock.uptimeMillis(); sendStringSync(value);
                keys.put(new JSONObject().put("key", "sendStringSync").put("value", value).put("startedAt", now).put("returnedAt", SystemClock.uptimeMillis()));
            }
            awaitInput(field, observations, "requested-text-observed", 5000, 0, row -> value.equals(row.getString("text")));
        } finally {
            write(new File(evidence, String.format(Locale.ROOT, "%s-text-input-%04d.json", phase, sequence)),
                identity().put("phase", phase).put("case", caseId).put("fieldId", field.getId()).put("requestedText", value)
                    .put("observations", observations).put("keys", keys).put("inputAttempts", 1).put("programmaticTextOrSelection", false).toString(2));
        }
    }
    interface InputCondition { boolean ready(JSONObject observation) throws Exception; }
    void awaitInput(EditText field, JSONArray observations, String stage, long timeout, long stableMs, InputCondition condition) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeout, stableSince = -1; String geometry = null;
        while (SystemClock.elapsedRealtime() < deadline) {
            JSONObject row = inputObservation(field).put("stage", stage); observations.put(row);
            String nextGeometry = row.getString("screenLocation") + ":" + row.getInt("imeBottom");
            if (condition.ready(row)) {
                if (stableSince < 0 || !nextGeometry.equals(geometry)) stableSince = SystemClock.elapsedRealtime();
                if (SystemClock.elapsedRealtime() - stableSince >= stableMs) return;
            } else stableSince = -1;
            geometry = nextGeometry; SystemClock.sleep(50);
        }
        throw new AssertionError("timeout: actual native input stage " + stage);
    }
    JSONObject inputObservation(EditText field) throws Exception {
        String[] value = {null}; boolean[] flags = new boolean[6]; int[] numbers = new int[5];
        runOnMainSync(() -> {
            value[0] = field.getText().toString(); numbers[0] = field.getSelectionStart(); numbers[1] = field.getSelectionEnd();
            int[] location = new int[2]; field.getLocationOnScreen(location); numbers[2] = location[0]; numbers[3] = location[1];
            flags[0] = field.hasFocus(); flags[1] = field.hasWindowFocus(); flags[2] = field.isShown();
            WindowInsets insets = field.getRootWindowInsets(); flags[3] = insets != null && insets.isVisible(WindowInsets.Type.ime());
            numbers[4] = insets == null ? -1 : insets.getInsets(WindowInsets.Type.ime()).bottom;
            InputMethodManager input = (InputMethodManager) target.getSystemService(Context.INPUT_METHOD_SERVICE);
            flags[4] = input != null && input.isActive(field); flags[5] = input != null && input.isAcceptingText();
        });
        return new JSONObject().put("observedAt", SystemClock.uptimeMillis()).put("text", value[0])
            .put("selectionStart", numbers[0]).put("selectionEnd", numbers[1]).put("screenLocation", numbers[2] + "," + numbers[3]).put("imeBottom", numbers[4])
            .put("focused", flags[0]).put("windowFocused", flags[1]).put("shown", flags[2]).put("imeVisible", flags[3]).put("inputActive", flags[4]).put("acceptingText", flags[5]);
    }
    boolean imeVisible() {
        boolean[] value = {false}; runOnMainSync(() -> { for (View root : WindowInspector.getGlobalWindowViews()) { WindowInsets insets = root.getRootWindowInsets(); if (root.isShown() && insets != null && insets.isVisible(WindowInsets.Type.ime())) value[0] = true; } }); return value[0];
    }
    void dismissIme() throws Exception { if (imeVisible()) { sendKeyDownUpSync(KeyEvent.KEYCODE_BACK); waitForIdleSync(); until("IME hidden", 5000, () -> !imeVisible()); } }
    void webTap(WebView web, String selector) throws Exception {
        js(web, "document.querySelector(" + JSONObject.quote(selector) + ").scrollIntoView({block:'center',inline:'nearest'})"); SystemClock.sleep(150);
        JSONObject point = new JSONObject(js(web, "(()=>{const e=document.querySelector(" + JSONObject.quote(selector) + "),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);return {x,y,width:innerWidth,hit:!!h&&(h===e||e.contains(h))};})()"));
        check(point.getBoolean("hit"), "unobscured web target " + selector); webGesture(web, point.getDouble("x"), point.getDouble("y"), 0, 0, 60, "web-tap");
    }
    void webGesture(WebView web, double x, double y, double dx, double dy, long duration, String label) throws Exception {
        int[] location = new int[2]; int[] size = new int[1]; runOnMainSync(() -> { web.getLocationOnScreen(location); size[0] = web.getWidth(); });
        float scale = size[0] / (float) Double.parseDouble(js(web, "innerWidth"));
        gesture(location[0] + (float) x * scale, location[1] + (float) y * scale, location[0] + (float) (x + dx) * scale, location[1] + (float) (y + dy) * scale, duration, label);
    }
    void gesture(float x, float y, float endX, float endY, long duration, String label) throws Exception {
        JSONArray events = new JSONArray(); long down = SystemClock.uptimeMillis(); inject(down, MotionEvent.ACTION_DOWN, x, y, events);
        int steps = x == endX && y == endY ? 1 : 12;
        for (int i = 1; i <= steps; i++) { long remaining = down + duration * i / steps - SystemClock.uptimeMillis(); if (remaining > 0) SystemClock.sleep(remaining); if (steps > 1) inject(down, MotionEvent.ACTION_MOVE, x + (endX - x) * i / steps, y + (endY - y) * i / steps, events); }
        inject(down, MotionEvent.ACTION_UP, endX, endY, events); waitForIdleSync(); SystemClock.sleep(220);
        write(new File(evidence, String.format(Locale.ROOT, "%s-input-%04d.json", phase, ++inputSequence)), identity().put("phase", phase).put("case", caseId).put("label", label).put("requestedDurationMs", duration).put("events", events).toString(2));
    }
    void inject(long down, int action, float x, float y, JSONArray events) throws Exception {
        long at = SystemClock.uptimeMillis(); MotionEvent event = MotionEvent.obtain(down, at, action, x, y, 0); event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        boolean accepted; try { accepted = getUiAutomation().injectInputEvent(event, false); } finally { event.recycle(); }
        events.put(new JSONObject().put("action", action).put("downTime", down).put("eventTime", at).put("dispatchReturnedAt", SystemClock.uptimeMillis()).put("x", x).put("y", y).put("accepted", accepted)); check(accepted, "device input accepted");
    }
    void injectAt(long down, long eventTime, int action, float x, float y, JSONArray events) throws Exception {
        long injectionStartedAt = SystemClock.uptimeMillis(); MotionEvent event = MotionEvent.obtain(down, eventTime, action, x, y, 0); event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        boolean accepted; try { accepted = getUiAutomation().injectInputEvent(event, false); } finally { event.recycle(); }
        long dispatchReturnedAt = SystemClock.uptimeMillis();
        events.put(new JSONObject().put("action", action).put("downTime", down).put("eventTime", eventTime).put("injectionStartedAt", injectionStartedAt)
            .put("dispatchReturnedAt", dispatchReturnedAt).put("eventTimeLagMs", injectionStartedAt - eventTime).put("x", x).put("y", y).put("accepted", accepted));
        check(accepted, "device input accepted");
    }
    void physicalBack() throws Exception {
        if (mode.equals("gestural")) {
            Point screen=screenSize();gesture(screen.x - 2, screen.y * .62f, screen.x - 132, screen.y * .62f + 2, 320, "system-right-edge-back");
        } else {
            systemButton("back");
        }
    }
    Point screenSize(){Point result=new Point();((WindowManager)target.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRealSize(result);return result;}
    void physicalHome() throws Exception {
        if (!mode.equals("gestural")) { systemButton("home"); return; }
        Point screen = screenSize(); int sequence = ++inputSequence; JSONArray events = new JSONArray();
        float x = screen.x * .5f, startY = screen.y - 2, endY = screen.y * .22f;
        final int steps = 10; final long interval = 16; long down = SystemClock.uptimeMillis();
        String name = String.format(Locale.ROOT, "%s-system-home-%04d", phase, sequence);
        write(new File(evidence, name + "-before-window.txt"), shell("dumpsys window"));
        try {
            down = SystemClock.uptimeMillis(); injectAt(down, down, MotionEvent.ACTION_DOWN, x, startY, events);
            // Space from the actual preceding dispatch: do not bunch overdue MOVE events into one millisecond.
            for (int i = 1; i <= steps; i++) {
                SystemClock.sleep(interval);
                float progress = i / (float) steps;
                float easedProgress = progress * progress * progress;
                float y = startY + (endY - startY) * easedProgress;
                injectAt(down, down + interval * i, MotionEvent.ACTION_MOVE, x, y, events);
            }
            SystemClock.sleep(interval);
            injectAt(down, down + interval * (steps + 1), MotionEvent.ACTION_UP, x, endY, events); waitForIdleSync();
        } finally {
            JSONObject receipt = identity().put("phase", phase).put("case", caseId).put("label", "system-bottom-home")
                .put("requestedDurationMs", steps * interval + interval).put("minimumMoveSpacingMs", interval).put("minimumReleaseSpacingMs", interval).put("trajectory", "ease-in-cubic")
                .put("eventTimeSchedule", "fixed-16ms-from-down").put("dispatchSpacing", "wait-after-prior-dispatch-return").put("catchUp", false)
                .put("inputAttempts", 1).put("keyeventFallback", false).put("events", events);
            if (events.length() >= 4) {
                JSONObject first = events.getJSONObject(events.length() - 4), last = events.getJSONObject(events.length() - 2);
                long elapsed = last.getLong("eventTime") - first.getLong("eventTime");
                receipt.put("tailObservedDurationMs", elapsed).put("tailUpwardPixelsPerSecond", elapsed > 0 ? (first.getDouble("y") - last.getDouble("y")) * 1000 / elapsed : JSONObject.NULL);
            }
            write(new File(evidence, String.format(Locale.ROOT, "%s-input-%04d.json", phase, sequence)), receipt.toString(2));
            write(new File(evidence, name + "-after-window.txt"), shell("dumpsys window"));
        }
    }
    void systemButton(String control)throws Exception {
        check(control.equals("back")||control.equals("home"),"explicit system navigation control");
        Point screen=screenSize();final int[] bottom={0};
        runOnMainSync(()->{WindowInsets insets=current.getWindow().getDecorView().getRootWindowInsets();check(insets!=null,"actual navigation insets");bottom[0]=insets.getInsets(WindowInsets.Type.navigationBars()).bottom;});
        check(bottom[0]>0&&bottom[0]<screen.y/3,"observed bottom navigation bar");
        Rect navigation=new Rect(0,screen.y-bottom[0],screen.x,screen.y),bounds=new Rect();
        JSONObject observed=null;JSONArray windows=new JSONArray();Map<String,JSONObject> matches=new LinkedHashMap<>();long deadline=SystemClock.elapsedRealtime()+3000;
        while(matches.isEmpty()&&SystemClock.elapsedRealtime()<deadline){
            windows=new JSONArray();matches=new LinkedHashMap<>();
            for(AccessibilityWindowInfo window:getUiAutomation().getWindows()){
                Rect frame=new Rect();window.getBoundsInScreen(frame);JSONArray nodes=new JSONArray();
                JSONObject windowRow=new JSONObject().put("windowId",window.getId()).put("type",window.getType()).put("bounds",frame.toShortString()).put("nodes",nodes);windows.put(windowRow);
                if(window.getType()!=AccessibilityWindowInfo.TYPE_SYSTEM||!Rect.intersects(frame,navigation))continue;
                systemButtonNodes(window.getRoot(),control,navigation,nodes,matches,window,frame);
            }
            if(matches.isEmpty())SystemClock.sleep(100);
        }
        JSONArray targets=new JSONArray();for(JSONObject match:matches.values())targets.put(match);
        if(targets.length()==1){observed=targets.getJSONObject(0);bounds.set(observed.getInt("left"),observed.getInt("top"),observed.getInt("right"),observed.getInt("bottom"));}
        String label=String.format(Locale.ROOT,"system-threebutton-%s-%04d",control,inputSequence+1);
        write(new File(evidence,phase+"-"+label+"-target.json"),identity().put("phase",phase).put("case",caseId).put("navigationArea",navigation.toShortString())
            .put("navigationBottomInset",bottom[0]).put("target",observed==null?JSONObject.NULL:observed).put("uniqueTargetCount",targets.length()).put("candidates",targets).put("windows",windows).put("keyeventFallback",false).toString(2));
        check(targets.length()==1&&observed!=null&&!bounds.isEmpty(),"one unambiguous observed system navigation "+control+" button inside actual navigation bar; no keyevent fallback");
        shot(label+"-before");gesture(bounds.exactCenterX(),bounds.exactCenterY(),bounds.exactCenterX(),bounds.exactCenterY(),60,"system-threebutton-"+control);shot(label+"-after");
    }
    void systemButtonNodes(AccessibilityNodeInfo node,String control,Rect navigation,JSONArray observed,Map<String,JSONObject> matches,AccessibilityWindowInfo window,Rect frame) throws Exception {
        if(node==null)return;
        String pkg=String.valueOf(node.getPackageName()),id=String.valueOf(node.getViewIdResourceName()),description=String.valueOf(node.getContentDescription());
        Rect bounds=new Rect();node.getBoundsInScreen(bounds);
        boolean owner=pkg.equals("com.android.systemui")||pkg.equals("com.google.android.apps.nexuslauncher");
        JSONObject details=new JSONObject().put("windowId",window.getId()).put("windowType",window.getType()).put("windowBounds",frame.toShortString())
            .put("owner",pkg).put("resourceId",id).put("description",description).put("nodeBounds",bounds.toShortString()).put("left",bounds.left).put("top",bounds.top).put("right",bounds.right).put("bottom",bounds.bottom)
            .put("visible",node.isVisibleToUser()).put("enabled",node.isEnabled()).put("clickable",node.isClickable());
        if(observed.length()<200&&(node.isClickable()||!description.equals("null")||!id.equals("null")))observed.put(details);
        boolean label=control.equals("back")?(description.equals("Back")||description.equals("返回")||description.equals("Hide keyboard")||description.equals("隐藏键盘")):(description.equals("Home")||description.equals("主屏幕"));
        if(node.isVisibleToUser()&&node.isEnabled()&&node.isClickable()&&owner&&!bounds.isEmpty()&&navigation.contains(bounds)&&(id.endsWith(":id/"+control)||label))matches.putIfAbsent(window.getId()+":"+bounds.toShortString(),details);
        for(int i=0;i<node.getChildCount();i++)systemButtonNodes(node.getChild(i),control,navigation,observed,matches,window,frame);
    }
    void shot(String label) throws Exception {
        check(label.matches("[A-Za-z0-9_-]+"), "safe screenshot name"); Bitmap bitmap = getUiAutomation().takeScreenshot(); check(bitmap != null, "actual emulator screenshot");
        String name = phase + "-" + label + ".png"; File file = new File(evidence, name); int w = bitmap.getWidth(), h = bitmap.getHeight();
        try (FileOutputStream output = new FileOutputStream(file)) { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output), "PNG saved"); } finally { bitmap.recycle(); }
        screenshots.put(new JSONObject().put("file", name).put("width", w).put("height", h).put("bytes", file.length()).put("sha256", hash(file)).put("case", caseId));
    }
    String shell(String command) throws Exception {
        try (ParcelFileDescriptor fd = getUiAutomation().executeShellCommand(command); InputStream input = new ParcelFileDescriptor.AutoCloseInputStream(fd); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192]; int size; while ((size = input.read(buffer)) != -1) output.write(buffer, 0, size); return output.toString("UTF-8");
        }
    }
    static String hash(File file) throws Exception { MessageDigest digest = MessageDigest.getInstance("SHA-256"); try (InputStream input = new FileInputStream(file)) { byte[] b = new byte[32768]; int n; while ((n = input.read(b)) != -1) digest.update(b, 0, n); } StringBuilder text = new StringBuilder(); for (byte b : digest.digest()) text.append(String.format(Locale.ROOT, "%02x", b & 255)); return text.toString(); }
    static void write(File file, String value) throws Exception { try (FileOutputStream output = new FileOutputStream(file)) { output.write(value.getBytes(StandardCharsets.UTF_8)); output.getFD().sync(); } }
}
