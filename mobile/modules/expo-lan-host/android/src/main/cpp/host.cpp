#include <jni.h>
#include <sys/socket.h>
#include <unistd.h>
#include <atomic>
#include <vector>
#include <string>
#include <cstring>
namespace node { int Start(int argc, char** argv); }
static std::atomic<bool> started{false};
static void fail(JNIEnv* env,const char* message){env->ThrowNew(env->FindClass("java/lang/IllegalStateException"),message);}
extern "C" JNIEXPORT jintArray JNICALL Java_com_littlegamehub_lanhost_NodeRuntime_socketPair(JNIEnv* env,jobject){
 int fds[2];if(socketpair(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0,fds)!=0){fail(env,"Private control socket unavailable");return nullptr;}
 jintArray result=env->NewIntArray(2);if(!result){close(fds[0]);close(fds[1]);return nullptr;}
 jint values[]={fds[0],fds[1]};env->SetIntArrayRegion(result,0,2,values);return result;
}
extern "C" JNIEXPORT jint JNICALL Java_com_littlegamehub_lanhost_NodeRuntime_runNode(JNIEnv* env,jobject,jobjectArray args){
 if(started.exchange(true)){fail(env,"Node may start only once per process");return -1;}
 const jsize count=env->GetArrayLength(args);if(count<2 || count>16){fail(env,"Invalid runtime arguments");return -1;}
 std::vector<std::string> values;size_t size=0;
 for(jsize i=0;i<count;i++){auto value=(jstring)env->GetObjectArrayElement(args,i);const char* chars=env->GetStringUTFChars(value,nullptr);if(!chars)return -1;values.emplace_back(chars);env->ReleaseStringUTFChars(value,chars);env->DeleteLocalRef(value);size+=values.back().size()+1;}
 if(size>16384){fail(env,"Runtime arguments too large");return -1;}
 std::vector<char> bytes(size);std::vector<char*> argv(count+1,nullptr);size_t at=0;
 for(jsize i=0;i<count;i++){argv[i]=bytes.data()+at;std::memcpy(argv[i],values[i].c_str(),values[i].size()+1);at+=values[i].size()+1;}
 return node::Start(count,argv.data());
}
