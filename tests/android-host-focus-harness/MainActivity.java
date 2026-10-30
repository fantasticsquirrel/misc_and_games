package com.littlegamehub.modalproof;
import android.app.Activity;
import android.app.Dialog;
import android.os.Bundle;
import android.os.Handler;
import android.content.Intent;
import android.widget.Button;
import android.util.Log;
import java.io.File;
import java.io.FileWriter;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.LifecycleRegistry;
import com.littlegamehub.lanhost.HostActivityGate;
public class MainActivity extends Activity implements LifecycleOwner {
  private final LifecycleRegistry lifecycle = new LifecycleRegistry(this);
  private final Handler main = new Handler();
  private boolean checksPassed = false;
  @Override public Lifecycle getLifecycle() { return lifecycle; }
  @Override protected void onStart() {super.onStart();lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_START);}
  @Override protected void onResume() {super.onResume();lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_RESUME);}
  @Override protected void onPause() {lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE);super.onPause();}
  @Override protected void onStop() {lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_STOP);super.onStop();}
  @Override protected void onDestroy() {
    lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_DESTROY);super.onDestroy();
    if(checksPassed){boolean denied=!HostActivityGate.canStart(this);append("destroyedGateDenied="+denied+"\n"+(denied?"PASS actual production lifecycle gate allows modal and rejects background/destroyed\n":"FAIL destroyed allowed\n"));}
  }
  private void append(String s){try(FileWriter o=new FileWriter(new File(getFilesDir(),"result.txt"),true)){o.write(s);}catch(Exception e){throw new RuntimeException(e);}Log.i("MODAL_PROOF",s);}
  private void waitFocus(android.view.View view,Runnable ready,int attempts) {
    if(view.hasWindowFocus()){ready.run();return;}
    if(attempts==0){append("FAIL window never received focus\n");return;}
    main.postDelayed(()->waitFocus(view,ready,attempts-1),1000);
  }
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);lifecycle.handleLifecycleEvent(Lifecycle.Event.ON_CREATE);
    Button base=new Button(this);base.setText("Base window");setContentView(base);
    waitFocus(getWindow().getDecorView(),()->{
      boolean baseFocused=hasWindowFocus();Dialog modal=new Dialog(this);Button start=new Button(this);start.setText("Host on this device");modal.setContentView(start);modal.show();
      waitFocus(modal.getWindow().getDecorView(),()->{
        boolean modalFocused=modal.getWindow().getDecorView().hasWindowFocus(),activityFocused=hasWindowFocus();
        boolean oldGate=activityFocused,actualGate=HostActivityGate.canStart(this);
        boolean resumed=lifecycle.getCurrentState()==Lifecycle.State.RESUMED;
        append("baseFocused="+baseFocused+" activityFocused="+activityFocused+" modalFocused="+modalFocused+" lifecycle="+lifecycle.getCurrentState()+" oldHostGuardAllows="+oldGate+" actualNewGateAllows="+actualGate+"\n");
        if(!(baseFocused&&modalFocused&&!activityFocused&&resumed&&!oldGate&&actualGate)){append("FAIL unexpected modal state\n");return;}
        modal.dismiss();startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME));
        main.postDelayed(()->{boolean denied=!HostActivityGate.canStart(this);append("backgroundLifecycle="+lifecycle.getCurrentState()+" backgroundGateDenied="+denied+"\n");if(!denied){append("FAIL background allowed\n");return;}checksPassed=true;finish();},2000);
      },30);
    },30);
  }
}
