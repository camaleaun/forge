// The stored states and texts of a window, read and written from one table: forge copies this file into apps that
// store many of them. A value of another kind, or a number out of its range, is left alone.
#pragma once
#import <Foundation/Foundation.h>
#include <string>

namespace forge_saved {

enum class Kind : char { Flag, Number, Choice, Text };
// `at` is the place in the array of its kind; a choice is stored as `value` while its flag is on.
struct Entry {
  const char* key;
  const char* value;
  long min;
  long max;
  int at;
  Kind kind;
};
struct Store {
  bool* flags;
  long* numbers;
  std::string* texts;
  void (*choose)(int);
};

__attribute__((noinline)) inline void load(NSUserDefaults* defaults, const Entry* entries, int count, const Store& store) {
  for (const Entry* entry = entries; entry != entries + count; ++entry) {
    id value = [defaults objectForKey:@(entry->key)];
    const bool number = [value isKindOfClass:[NSNumber class]];
    switch (entry->kind) {
      case Kind::Flag:
        if (number) store.flags[entry->at] = [value boolValue];
        break;
      case Kind::Number:
        if (number && [value integerValue] >= entry->min && [value integerValue] <= entry->max) store.numbers[entry->at] = [value integerValue];
        break;
      case Kind::Choice:
        if ([value isKindOfClass:[NSString class]] && [value isEqual:@(entry->value)]) store.choose(entry->at);
        break;
      case Kind::Text:
        if ([value isKindOfClass:[NSString class]]) store.texts[entry->at] = [value UTF8String];
        break;
    }
  }
}

__attribute__((noinline)) inline void save(NSUserDefaults* defaults, const Entry* entries, int count, const Store& store) {
  for (const Entry* entry = entries; entry != entries + count; ++entry) {
    NSString* key = @(entry->key);
    switch (entry->kind) {
      case Kind::Flag:
        [defaults setBool:store.flags[entry->at] forKey:key];
        break;
      case Kind::Number:
        [defaults setInteger:store.numbers[entry->at] forKey:key];
        break;
      case Kind::Choice:
        if (store.flags[entry->at]) [defaults setObject:@(entry->value) forKey:key];
        break;
      case Kind::Text:
        [defaults setObject:@(store.texts[entry->at].c_str()) forKey:key];
        break;
    }
  }
}

}  // namespace forge_saved
