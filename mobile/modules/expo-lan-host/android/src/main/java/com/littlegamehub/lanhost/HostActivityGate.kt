package com.littlegamehub.lanhost

import android.app.Activity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner

/** A Dialog may own window focus while its Activity is still resumed. */
internal object HostActivityGate {
  @JvmStatic fun canStart(activity:Activity?):Boolean =
    activity!=null && !activity.isFinishing && !activity.isDestroyed &&
      (activity as? LifecycleOwner)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED)==true
}
