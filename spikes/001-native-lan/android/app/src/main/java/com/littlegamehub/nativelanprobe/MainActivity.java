package com.littlegamehub.nativelanprobe;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.text.InputType;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.time.Instant;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public final class MainActivity extends Activity {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private EditText tokenInput;
    private TextView evidence;
    private Button runButton;
    private ProbeClient activeClient;
    private Future<?> activeTask;
    private boolean attemptStarted;
    private boolean reconnectOnStart;
    private long runGeneration;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(createContent());
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (reconnectOnStart && tokenInput != null && !tokenInput.getText().toString().isEmpty()) {
            reconnectOnStart = false;
            append("LIFECYCLE onStart: running fresh HTTPS/WSS reconnect evidence");
            runProbe("RESUME");
        } else if (runButton != null) {
            runButton.setEnabled(true);
        }
    }

    @Override
    protected void onStop() {
        if (attemptStarted) reconnectOnStart = true;
        cancelActiveProbe();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        cancelActiveProbe();
        executor.shutdownNow();
        super.onDestroy();
    }

    private ScrollView createContent() {
        int padding = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(padding, padding, padding, padding);
        layout.setBackgroundColor(Color.rgb(242, 248, 247));

        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextSize(25);
        title.setTextColor(Color.rgb(16, 42, 39));
        layout.addView(title);

        TextView endpoint = new TextView(this);
        endpoint.setText(getString(R.string.endpoint_description, BuildConfig.PROBE_HOST, BuildConfig.PROBE_PORT));
        endpoint.setTextSize(15);
        endpoint.setPadding(0, padding / 2, 0, padding);
        layout.addView(endpoint);

        tokenInput = new EditText(this);
        tokenInput.setHint(R.string.token_hint);
        tokenInput.setSingleLine(true);
        tokenInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        layout.addView(tokenInput, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        runButton = new Button(this);
        runButton.setText(R.string.run_probe);
        runButton.setOnClickListener(view -> runProbe("MANUAL"));
        layout.addView(runButton);

        evidence = new TextView(this);
        evidence.setText(R.string.ready_message);
        evidence.setTextIsSelectable(true);
        evidence.setTextSize(14);
        evidence.setPadding(0, padding, 0, 0);
        layout.addView(evidence);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(layout);
        return scroll;
    }

    private void runProbe(String reason) {
        String token = tokenInput.getText().toString().trim();
        if (!token.matches("[A-Za-z0-9_-]{43}")) {
            append("FAIL  Token must be the 43-character value from the protected token file");
            return;
        }
        cancelActiveProbe();
        long generation = ++runGeneration;
        attemptStarted = true;
        runButton.setEnabled(false);
        append(reason + " attempt @ " + Instant.now());
        final ProbeClient client;
        try {
            client = new ProbeClient(token);
            activeClient = client;
        } catch (Exception error) {
            append("FAIL  " + safeMessage(error));
            runButton.setEnabled(true);
            return;
        }
        activeTask = executor.submit(() -> {
            try {
                client.runEvidenceSequence(message -> appendFromWorker(generation, client, message));
                appendFromWorker(generation, client, "PASS  Complete native evidence sequence");
            } catch (Exception error) {
                appendFromWorker(generation, client, "FAIL  " + safeMessage(error));
            } finally {
                runOnUiThread(() -> finishRun(generation, client));
            }
        });
    }

    private void cancelActiveProbe() {
        runGeneration += 1;
        ProbeClient client = activeClient;
        activeClient = null;
        Future<?> task = activeTask;
        activeTask = null;
        if (client != null) client.cancel();
        if (task != null) task.cancel(true);
    }

    private void appendFromWorker(long generation, ProbeClient client, String message) {
        runOnUiThread(() -> {
            if (generation == runGeneration && activeClient == client) append(message);
        });
    }

    private void finishRun(long generation, ProbeClient client) {
        if (generation != runGeneration || activeClient != client) return;
        activeClient = null;
        activeTask = null;
        runButton.setEnabled(true);
    }

    private void append(String message) {
        evidence.append(message + "\n");
    }

    private static String safeMessage(Exception error) {
        String message = error.getMessage();
        if (message == null || message.isBlank()) return error.getClass().getSimpleName();
        return message.replaceAll("Bearer\\s+[^\\s]+", "Bearer [redacted]");
    }
}
